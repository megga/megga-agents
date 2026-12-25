// L'alerte de service à MEGGA (docs/alertes.md, § 2) : toutes les cinq minutes, la porte lit la dépense du jour dans la
// passerelle. Deux signaux : une caisse qui a engagé 80 % de son plafond, et une passerelle qui ne répond pas trois fois de suite.
//
// Le canal est celui des mesures de nuit (src/titulaire/mesures.ts) : une ligne de alertes_envoyees par jour et par signal, la
// ligne de journal « alerte », et un e-mail à ALERTES_A si elle est posée. Des nombres seulement : aucun titulaire, aucun texte
// d'erreur. Aucune instance n'est réveillée.

import { jourDe } from "../../commun/mesures";
import type { DepenseDuJour } from "../../commun/modele";
import type { Env } from "../env";

/** Le cron de wrangler.jsonc. */
export const CRON_ALERTES = "*/5 * * * *";
/** La part du plafond du jour, dépensée ou réservée, à partir de laquelle une caisse est signalée. */
export const SEUIL_DEPENSE = 0.8;
const ESSAIS = 3;
/** L'attente entre deux essais : un redéploiement ou une coupure de quelques secondes ne sonne pas. */
const ATTENTE_MS = 10_000;
/** La « zone » de ces lignes dans alertes_envoyees : le service entier, pas une zone de titulaires. */
const ZONE = "service";

type EnvAlerte = Pick<Env, "ANNUAIRE" | "PASSERELLE" | "ALERTES_A" | "COURRIEL" | "COURRIEL_COMPTE_DE">;

/** Les caisses, « injoignable » après trois échecs, ou null quand la passerelle en ligne n'a pas encore cette lecture. */
async function lire(env: EnvAlerte, attente: number): Promise<DepenseDuJour[] | "injoignable" | null> {
  for (let essai = 1; ; essai++) {
    try {
      return env.PASSERELLE.depenses ? await env.PASSERELLE.depenses() : null;
    } catch (e) {
      // Une passerelle d'avant : la méthode manque, rien n'est en panne.
      if (/does not implement/i.test(String((e as Error)?.message))) return null;
      if (essai >= ESSAIS) return "injoignable";
      await new Promise((r) => setTimeout(r, attente));
    }
  }
}

/** Une alerte par signal et par jour (UTC, comme la trésorerie) : seul le passage qui pose la ligne la journalise et l'envoie. */
async function signaler(env: EnvAlerte, jour: number, signal: string, objet: string, lignes: string[], nombres: Record<string, number> = {}): Promise<boolean> {
  // appels et echecs comptent des gestes d'application : zéro ici, les nombres de l'alerte sont dans le journal et l'e-mail.
  const pose = await env.ANNUAIRE.prepare("INSERT INTO alertes_envoyees (jour, zone, application, appels, echecs, le) VALUES (?, ?, ?, 0, 0, ?) ON CONFLICT DO NOTHING RETURNING jour")
    .bind(jour, ZONE, signal, Date.now())
    .all();
  if (!pose.results.length) return false;
  console.log(JSON.stringify({ porte: "alerte", signal, ...nombres }));
  if (!env.ALERTES_A || !env.COURRIEL || !env.COURRIEL_COMPTE_DE) return true;
  const date = new Date(jour).toISOString().slice(0, 10);
  try {
    await env.COURRIEL.send({ to: env.ALERTES_A, from: { email: env.COURRIEL_COMPTE_DE, name: "MEGGA" }, subject: `alerte clone, ${objet}, ${date}`, text: [`jour : ${date}`, ...lignes].join("\n") });
  } catch (e) {
    console.log(JSON.stringify({ porte: "alerte-courriel-en-echec", genre: String((e as { name?: string })?.name ?? "erreur").slice(0, 60) }));
  }
  return true;
}

const dollars = (micro: number) => (micro / 1_000_000).toFixed(2);

/** Un passage : le nombre d'alertes parties. */
export async function passage(env: EnvAlerte, maintenant = Date.now(), attente = ATTENTE_MS): Promise<number> {
  const jour = jourDe(maintenant);
  const caisses = await lire(env, attente);
  if (caisses === null) return 0;
  if (caisses === "injoignable")
    return Number(await signaler(env, jour, "passerelle-injoignable", "la passerelle des modèles ne répond pas", [`essais de suite sans réponse : ${ESSAIS}`]));
  let parties = 0;
  for (const c of caisses) {
    // Un plafond à zéro est un robinet fermé exprès (docs/clone-agent/22, § 3) : pas une dépense qui monte.
    if (c.plafond <= 0 || c.depense + c.reserve < c.plafond * SEUIL_DEPENSE) continue;
    const part = Math.round(((c.depense + c.reserve) / c.plafond) * 100);
    const nom = `${c.fournisseur}, ${c.gratuit ? "part des comptes gratuits" : "tous les comptes"}`;
    const parti = await signaler(
      env, jour, `depense-${c.fournisseur}${c.gratuit ? "-gratuit" : ""}`, `dépense du jour à ${part} % du plafond (${nom})`,
      [`caisse : ${nom}`, `dépensé : ${dollars(c.depense)} $`, `réservé : ${dollars(c.reserve)} $`, `plafond du jour : ${dollars(c.plafond)} $`],
      { part, depense: c.depense, reserve: c.reserve, plafond: c.plafond },
    );
    if (parti) parties++;
  }
  return parties;
}
