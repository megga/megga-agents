// L'avis des onze mois (conditions, section 11 ; E9, première pièce) : « Après une résiliation, votre compte reste ouvert sans
// abonnement : après 30 jours sans visite, le clone se met en veille ; au bout de 11 mois, nous vous écrivons ; au bout de
// 12 mois sans retour, tout est effacé. » Cette pièce n'envoie que l'avis (a-effacement) : RIEN N'EST EFFACÉ ICI.
// L'effacement est dans src/porte/effacement-douze.ts, derrière son propre drapeau (EFFACEMENT), et relit la date annoncée.
//
// Un passage par jour (le second cron de wrangler.jsonc), fermé par défaut (AVIS_EFFACEMENT) : « a-vide » ne fait que lister
// ce qu'il ferait, « ouverte » écrit. La route de l'administration (GET /interne/admin/effacement) le joue toujours à vide.
//
// Un compte n'est averti que s'il est déjà en veille POUR CE DÉLAI (`veille_le >= DEPUIS`, src/porte/veille.ts : la fin de
// l'abonnement, ou la naissance d'un compte jamais abonné) : la veille a donc été annoncée, et aucune visite n'a eu lieu depuis
// (une visite lève la veille). Puis, comme pour la veille, tous ses abonnements relus chez Stripe, et l'instance qui confirme
// qu'elle est sans abonnement avant d'écrire.
//
// Les onze mois se comptent comme les douze de `effacementLe` : depuis le dernier signe de vie (la fin de l'abonnement ou la
// naissance, ou la dernière visite si elle est plus récente). La date annoncée est `effacementLe`, mais jamais moins d'un mois après
// l'avis : un passage resté fermé longtemps n'annonce pas une date passée, ni trop proche (« dans un mois », dit l'e-mail).
//
// Ce que l'effacement exige (src/porte/effacement-douze.ts, qui tranche les deux questions laissées ici), relu à l'instant
// d'effacer (aucune marque ne suffit seule) :
// - dans l'annuaire : `CONCERNE` (src/porte/veille.ts), et `avis_effacement_le >= DEPUIS` (aucune visite depuis l'avis : elle
//   lève la marque) ;
// - chez Stripe : tous les abonnements du client relus, aucun dans `BLOQUANTS`, et aucun du tout pour un compte sans date ;
// - dans l'instance : `abonnement.etat(m) === 'sans'` (un accès offert ne déplace pas `sans_le`), et `effacement_avis` à
//   l'état « envoye », du même départ (`depuisLe`) et du même `effacementLe` que ceux qu'il recalcule depuis l'annuaire, la fin du
//   jour annoncé passée dans le fuseau gardé (Titulaire.avisEffacement) ;
// - une preuve d'absence qui ne dépende pas de la seule écriture de `vu_le` (src/index.ts l'écrit sans relever ses pannes),
//   et une décision sur ce qui compte comme retour : aujourd'hui, seules les requêtes du clone avec session avancent `vu_le`,
//   pas une connexion à la console seule (/interne/session) ;
// - l'accès offert puis retiré : le retrait repose `sans_le` au jour du retrait (`MAJ_SANS_LE`, src/porte/paiement.ts), la
//   veille d'avant ne compte plus et la période offerte n'est pas une absence. Reste à trancher le cas où l'annuaire n'a
//   jamais vu le statut `offert` (son écriture en échec) : `sans_le` n'y bouge pas, seule l'instance le sait ;
// - l'ordre : la première écriture est `UPDATE titulaires SET etat = 'efface' … WHERE` sur les mêmes valeurs relues
//   (`INCHANGE`, `veille_le`, `avis_effacement_le`, et la condition de candidat), `changes` vérifié, ce qui coupe les
//   sessions ; l'instance ne se vide qu'ensuite, et un retour pendant ce temps trouve un compte fermé.

import type { Env } from "../env";
import { instanceDe } from "./instances";
import { cleEnOrdre, modeVoulu, moisApres, PanneStripe } from "./stripe";
import {
  abonnementsDe,
  BLOQUANTS,
  COLONNES as COLONNES_VEILLE,
  CONCERNE,
  concerne,
  departAuHasard,
  dernierSigne,
  DEPUIS,
  depuisLe,
  effacementLe,
  INCHANGE,
  type LigneVeille,
  type Repere,
  valeursLues,
} from "./veille";

const JOUR = 86_400_000;
/** Onze mois sans retour : l'avis. */
export const AVIS_MOIS = 11;
/**
 * Le tri de l'annuaire, avant le calcul exact : onze mois durent au moins 334 jours (un 31 mars et le 28 février d'après).
 * 330 laisse de la marge ; seul `doitAvertir` décide.
 */
const AVIS_JOURS_AU_MOINS = 330;
/** Les comptes examinés au plus par passage : une lecture chez Stripe chacun, comme la veille (LOT_VEILLE). */
export const LOT_AVIS = 200;
const PAGE = 50;
/** Autant d'avis en échec à la suite, sans un seul envoi entre eux : l'envoi est en panne, le passage s'arrête. */
const ECHECS_MAX = 5;
/**
 * Une veille posée depuis au moins autant de jours avant l'avis : le jour où la veille s'ouvre sur un compte absent depuis
 * longtemps, les deux e-mails ne partent pas le même matin.
 */
export const VEILLE_AVANT_AVIS_JOURS = 7;
/** Le cron de ce passage (wrangler.jsonc), à part de celui de la veille : chacun garde ses lectures chez Stripe. */
export const CRON_AVIS = "47 3 * * *";

export type ModeAvis = "fermee" | "a-vide" | "ouverte";
/** « fermee » sauf « a-vide » ou « ouverte » écrits tels quels. */
export const modeAvis = (env: Env): ModeAvis =>
  env.AVIS_EFFACEMENT === "a-vide" || env.AVIS_EFFACEMENT === "ouverte" ? env.AVIS_EFFACEMENT : "fermee";

export type LigneAvis = LigneVeille & { avis_effacement_le: number | null };

/** Le jour de l'avis : onze mois après le dernier signe de vie. */
export const avisLe = (l: Repere): number => moisApres(dernierSigne(l), AVIS_MOIS);

/** La date annoncée : douze mois après le dernier signe de vie, et au moins un mois après l'avis. */
export const annonceLe = (l: Repere, maintenant: number): number =>
  Math.max(effacementLe(l), moisApres(maintenant, 1));

/** Ce compte doit-il recevoir l'avis à `maintenant` ? Tout ce que l'annuaire seul peut dire ; Stripe et l'instance suivent. */
export function doitAvertir(l: LigneAvis, maintenant: number): boolean {
  const depuis = depuisLe(l);
  if (!concerne(l) || depuis > maintenant) return false;
  // En veille pour ce délai, et aucune visite depuis (elle lève la veille dans la même écriture).
  if (l.veille_le === null || l.veille_le < depuis || l.veille_le > maintenant - VEILLE_AVANT_AVIS_JOURS * JOUR) return false;
  if (l.vu_le !== null && l.vu_le > l.veille_le) return false;
  // Déjà averti pour ce délai, sans visite depuis.
  if (l.avis_effacement_le !== null && l.avis_effacement_le >= depuis) return false;
  return maintenant >= avisLe(l);
}

export type Rapport = {
  mode: ModeAvis;
  /** Examinés : candidats de l'annuaire. */
  examines: number;
  /** Avertis (ou qui le seraient, à vide), avec la date annoncée (gardée par l'instance si l'avis était déjà parti). */
  avis: { id: string; effacementLe: number }[];
  /** Un abonnement vivant chez Stripe alors que l'annuaire dit `sans` : laissés, l'annuaire est en retard. */
  vivants: string[];
  /**
   * L'instance refuse (offert, essai, pause, pas d'avis de veille, pas d'adresse…), le client est inconnu de Stripe, ou un compte
   * sans date a la trace d'un abonnement chez Stripe ou dans l'instance.
   */
  refuses: string[];
  /** L'avis n'est pas parti : rien n'est marqué, le passage suivant réessaie. */
  echecs: string[];
  /** Plus de LOT_AVIS candidats : le reste attend. */
  lotPlein: boolean;
  /** Stripe en panne : le passage s'arrête là. */
  panneStripe: boolean;
  /** Avis partis dont la marque n'a pas pu s'écrire : le passage suivant la pose (l'instance répond « deja »). */
  marquesEnPanne: number;
};

const COLONNES = `${COLONNES_VEILLE}, avis_effacement_le`;
/**
 * Ce qu'un compte doit être pour recevoir l'avis, relu à la lecture ET à l'écriture. Une constante à part, comme celle de la
 * veille : elle LIT `statut`, et le garde des écritures de `statut` (outils/ecritures-statut.test.mjs) ne voit que celles qui
 * l'écrivent.
 */
const CANDIDAT =
  `${CONCERNE} AND veille_le IS NOT NULL AND veille_le >= ${DEPUIS} AND (vu_le IS NULL OR vu_le <= veille_le) ` +
  `AND (avis_effacement_le IS NULL OR avis_effacement_le < ${DEPUIS})`;

/**
 * Un passage : les candidats de l'annuaire, parcourus par identifiant depuis un point tiré au hasard puis repris au début
 * (comme la veille) ; chacun relu chez Stripe ; en « ouverte », l'avis demandé à l'instance, puis marqué. `mode` peut être
 * forcé à « a-vide » (la route de l'administration). `depart` : pour les essais.
 */
export async function passage(env: Env, maintenant = Date.now(), mode: ModeAvis = modeAvis(env), depart = departAuHasard()): Promise<Rapport> {
  const r: Rapport = { mode, examines: 0, avis: [], vivants: [], refuses: [], echecs: [], lotPlein: false, panneStripe: false, marquesEnPanne: 0 };
  if (mode === "fermee" || modeVoulu(env) !== "reel" || !cleEnOrdre(env)) return r;
  const seuil = maintenant - AVIS_JOURS_AU_MOINS * JOUR;
  let echecsDeSuite = 0;
  for (const tour of [0, 1] as const) {
    let apres = tour === 0 ? depart : "";
    for (;;) {
      const { results } = await env.ANNUAIRE.prepare(
        `SELECT ${COLONNES} FROM titulaires WHERE ${CANDIDAT} AND ${DEPUIS} <= ? AND (vu_le IS NULL OR vu_le <= ?) AND veille_le <= ? ` +
          `AND id > ?${tour === 1 ? " AND id <= ?" : ""} ORDER BY id LIMIT ?`,
      )
        .bind(seuil, seuil, maintenant - VEILLE_AVANT_AVIS_JOURS * JOUR, apres, ...(tour === 1 ? [depart] : []), PAGE)
        .all<LigneAvis>();
      for (const l of results) {
        if (r.examines >= LOT_AVIS) {
          r.lotPlein = true;
          return r;
        }
        r.examines++;
        apres = l.id;
        if (!doitAvertir(l, maintenant)) continue;
        let tous;
        try {
          tous = await abonnementsDe(env, l);
        } catch (e) {
          if (!(e instanceof PanneStripe)) throw e;
          r.panneStripe = true;
          return r;
        }
        if (tous === null) {
          r.refuses.push(l.id);
          continue;
        }
        if (tous.some((s) => BLOQUANTS.has(s.status))) {
          r.vivants.push(l.id);
          continue;
        }
        // Sans date dans l'annuaire, un abonnement même fini chez Stripe : laissé, comme à la veille.
        if (l.sans_le === null && tous.length) {
          r.refuses.push(l.id);
          continue;
        }
        if (mode === "a-vide") {
          r.avis.push({ id: l.id, effacementLe: annonceLe(l, maintenant) });
          continue;
        }
        const issue = await avertir(env, l, maintenant, r);
        if (issue === "echec") echecsDeSuite++;
        else if (issue === "envoye") echecsDeSuite = 0;
        if (echecsDeSuite >= ECHECS_MAX) return r;
      }
      if (results.length < PAGE) break;
    }
  }
  return r;
}

/**
 * Demander l'avis à l'instance, qui relit elle-même le compte dans l'annuaire juste avant d'écrire, puis marquer l'annuaire
 * SEULEMENT si l'avis est parti (ou l'était déjà), et seulement si le compte n'a pas bougé entre-temps : la marque ne dit
 * jamais « averti » sans e-mail, et un passage arrêté au milieu ne laisse rien qui bloque le suivant.
 */
async function avertir(env: Env, l: LigneAvis, maintenant: number, r: Rapport): Promise<"envoye" | "deja" | "refuse" | "echec"> {
  let issue: "envoye" | "deja" | "refuse" | "echec";
  let annonce = annonceLe(l, maintenant);
  try {
    const moi = await instanceDe(env, l.id, l.zone);
    const rendu = await moi.avisEffacement({
      sansLe: depuisLe(l),
      effacementLe: effacementLe(l),
      annonce,
      vuLe: l.vu_le,
      veilleLe: l.veille_le!,
      jamais: l.sans_le === null,
    });
    issue = rendu.issue;
    annonce = rendu.annonce ?? annonce;
  } catch {
    issue = "echec";
  }
  if (issue === "refuse" || issue === "echec") {
    (issue === "refuse" ? r.refuses : r.echecs).push(l.id);
    return issue;
  }
  // Une visite entre l'envoi et la marque : la marque ne se pose pas, l'avis suivant dira la nouvelle date. Une panne de
  // l'annuaire ici n'arrête pas le passage : le suivant reçoit « deja » de l'instance et pose la marque.
  await env.ANNUAIRE.prepare(`UPDATE titulaires SET avis_effacement_le = ? WHERE ${INCHANGE} AND veille_le = ? AND ${CANDIDAT}`)
    .bind(maintenant, ...valeursLues(l), l.veille_le)
    .run()
    .catch(() => {
      r.marquesEnPanne++;
    });
  r.avis.push({ id: l.id, effacementLe: annonce });
  return issue;
}

/** Le passage du cron : une ligne de journal, des nombres seulement. */
export async function passageDuJour(env: Env, maintenant = Date.now()): Promise<void> {
  const mode = modeAvis(env);
  if (mode === "fermee") return;
  const r = await passage(env, maintenant, mode);
  console.log(
    JSON.stringify({
      porte: "avis-effacement",
      mode,
      examines: r.examines,
      avis: r.avis.length,
      vivants: r.vivants.length,
      refuses: r.refuses.length,
      echecs: r.echecs.length,
      lotPlein: r.lotPlein,
      panneStripe: r.panneStripe,
      marquesEnPanne: r.marquesEnPanne,
    }),
  );
}
