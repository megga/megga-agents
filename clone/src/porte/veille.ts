// La veille d'un compte sans abonnement (conditions, section 11 ; E8, deuxième pièce) : « Après une résiliation, votre compte
// reste ouvert sans abonnement : après 30 jours sans visite, le clone se met en veille ; au bout de 11 mois, nous vous
// écrivons ; au bout de 12 mois sans retour, tout est effacé. » Cette pièce pose la veille et envoie son avis (a-veille) ;
// l'avis des onze mois et l'effacement viendront après, et liront `effacementLe` ci-dessous.
//
// Ce que la veille change pour le clone : rien de plus que d'être sans abonnement, où il attend déjà. Elle se marque
// (`titulaires.veille_le`), s'annonce une fois, et tombe à la première visite.
//
// Un passage par jour (le cron de wrangler.jsonc), fermé par défaut (VEILLE) : « a-vide » ne fait que compter ce qu'il ferait,
// « ouverte » agit. Rien n'est jamais effacé ici.
//
// Les exigences de migrations/0008_veille.sql, pour chaque compte : `statut = 'sans'`, `stripe_mode = 'reel'`, une date de
// fin d'abonnement, les visites comptées, et TOUS ses abonnements relus chez Stripe avant d'écrire (un événement perdu laisse
// `sans` sur un compte abonné). Puis l'instance confirme qu'elle est sans abonnement (ni offert, ni essai, ni pause) avant
// d'écrire au titulaire.

import type { Env } from "../env";
import { instanceDe } from "./instances";
import { abonnementsDu, cleEnOrdre, modeVoulu, moisApres, ouAbsent, PanneStripe, VIVANTS } from "./stripe";

/**
 * Les abonnements qui empêchent la veille : les vivants, et ceux qui peuvent le redevenir sans nouvelle résiliation (un
 * premier paiement en attente, une pause chez Stripe). Ensemble local : `VIVANTS` sert ailleurs, et n'est pas touché.
 */
export const BLOQUANTS = new Set([...VIVANTS, "incomplete", "paused"]);

const JOUR = 86_400_000;
/** Trente jours sans visite après la fin de l'abonnement : la veille. */
export const VEILLE_JOURS = 30;
/** Le cron de ce passage (wrangler.jsonc). */
export const CRON_VEILLE = "17 3 * * *";
/** Douze mois sans retour : l'effacement (annoncé dans l'avis de la veille, fait par une pièce à venir). */
export const EFFACEMENT_MOIS = 12;
/**
 * Les comptes examinés au plus par passage (chacun coûte une lecture chez Stripe, et en tout trois à quatre sous-requêtes :
 * ne pas l'agrandir sans compter la limite d'un Worker) ; le reste attend le passage suivant.
 */
export const LOT_VEILLE = 200;
const PAGE = 50;
/** Autant d'avis en échec à la suite, sans un seul envoi entre eux : l'envoi est en panne, le passage s'arrête. */
const ECHECS_MAX = 5;

export type ModeVeille = "fermee" | "a-vide" | "ouverte";
/** « fermee » sauf « a-vide » ou « ouverte » écrits tels quels. */
export const modeVeille = (env: Env): ModeVeille => (env.VEILLE === "a-vide" || env.VEILLE === "ouverte" ? env.VEILLE : "fermee");

/**
 * « En veille » se lit `statut = 'sans' AND veille_le >= sans_le` : une veille d'une résiliation passée (ou restée posée sur
 * un compte qui s'est réabonné sans visite, `sans_le` alors NULL) ne compte pas.
 */
export type LigneVeille = {
  id: string;
  zone: string;
  etat: string;
  coupe: number;
  statut: string | null;
  stripe_mode: string | null;
  stripe_client: string | null;
  sans_le: number | null;
  vu_le: number | null;
  veille_le: number | null;
};

/**
 * Le dernier signe de vie : la fin de l'abonnement, ou la dernière visite si elle est plus récente. `vu_le` est le début du
 * jour (UTC) de la visite : le jour entier compte, pour ne jamais compter trop tôt.
 */
export function dernierSigne(l: Pick<LigneVeille, "sans_le" | "vu_le">): number {
  return Math.max(l.sans_le ?? 0, l.vu_le === null ? 0 : l.vu_le + JOUR);
}

/**
 * Le jour avant lequel rien ne s'efface : douze mois après le dernier signe de vie (« 12 mois sans retour »). L'avis de la
 * veille l'annonce (« garde tout jusqu'au ») ; une visite plus tard ne fait que le reculer. L'effacement, quand il viendra,
 * devra compter de la même façon, et jamais avant la fin de ce jour dans le fuseau du titulaire.
 */
export const effacementLe = (l: Pick<LigneVeille, "sans_le" | "vu_le">): number => moisApres(dernierSigne(l), EFFACEMENT_MOIS);

/** Ce compte entre-t-il en veille à `maintenant` ? Tout ce que l'annuaire seul peut dire ; Stripe et l'instance suivent. */
export function entreEnVeille(l: LigneVeille, maintenant: number): boolean {
  if (l.etat !== "actif" || l.coupe !== 0 || l.statut !== "sans" || l.stripe_mode !== "reel" || !l.stripe_client) return false;
  if (l.sans_le === null || l.sans_le > maintenant) return false;
  // Une veille posée pour une résiliation passée ne compte plus ; une veille de celle-ci, si.
  if (l.veille_le !== null && l.veille_le >= l.sans_le) return false;
  return maintenant - dernierSigne(l) >= VEILLE_JOURS * JOUR;
}

export type Rapport = {
  mode: ModeVeille;
  /** Examinés : candidats de l'annuaire. */
  examines: number;
  /** Mis en veille (ou qui le seraient, à vide). */
  veilles: string[];
  /** Un abonnement vivant chez Stripe alors que l'annuaire dit `sans` : laissés, l'annuaire est en retard. */
  vivants: string[];
  /** L'instance n'est pas sans abonnement (offert, essai, pause…), ou le client est introuvable chez Stripe : laissés. */
  refuses: string[];
  /** L'avis n'est pas parti : la veille est retirée, le passage suivant réessaie. */
  echecs: string[];
  /** Plus de LOT_VEILLE candidats : le reste attend. */
  lotPlein: boolean;
  /** Stripe en panne : le passage s'arrête là. */
  panneStripe: boolean;
};

const COLONNES = "id, zone, etat, coupe, statut, stripe_mode, stripe_client, sans_le, vu_le, veille_le";
/**
 * Ce qu'un compte doit être pour entrer en veille, relu à la lecture ET à l'écriture. Une constante à part : cette condition
 * LIT `statut`, et le garde des écritures de `statut` (outils/ecritures-statut.test.mjs) ne doit voir que celles qui l'écrivent.
 */
const CANDIDAT =
  "etat = 'actif' AND coupe = 0 AND statut = 'sans' AND stripe_mode = 'reel' AND stripe_client IS NOT NULL AND sans_le IS NOT NULL " +
  "AND (veille_le IS NULL OR veille_le < sans_le)";

/**
 * Un passage : les candidats de l'annuaire, parcourus par identifiant depuis un point tiré au hasard puis repris au début,
 * pour qu'un compte laissé chaque jour (abonnement vivant, refus de l'instance) ne bouche jamais la file des autres ; chacun
 * relu chez Stripe ; en « ouverte », la veille posée puis l'avis demandé à l'instance. `mode` peut être forcé à « a-vide »
 * (la route de l'administration). `depart` : pour les essais.
 */
export async function passage(env: Env, maintenant = Date.now(), mode: ModeVeille = modeVeille(env), depart = departAuHasard()): Promise<Rapport> {
  const r: Rapport = { mode, examines: 0, veilles: [], vivants: [], refuses: [], echecs: [], lotPlein: false, panneStripe: false };
  // Seul le paiement réel compte (0008) ; sans sa clé, aucun appel à Stripe.
  if (mode === "fermee" || modeVoulu(env) !== "reel" || !cleEnOrdre(env)) return r;
  const seuilFin = maintenant - VEILLE_JOURS * JOUR;
  const seuilVu = seuilFin - JOUR;
  let echecsDeSuite = 0;
  // Deux tours : de `depart` à la fin, puis du début jusqu'à `depart` compris.
  for (const tour of [0, 1] as const) {
    let apres = tour === 0 ? depart : "";
    for (;;) {
      const { results } = await env.ANNUAIRE.prepare(
        `SELECT ${COLONNES} FROM titulaires WHERE ${CANDIDAT} AND sans_le <= ? AND (vu_le IS NULL OR vu_le <= ?) ` +
          `AND id > ?${tour === 1 ? " AND id <= ?" : ""} ORDER BY id LIMIT ?`,
      )
        .bind(seuilFin, seuilVu, apres, ...(tour === 1 ? [depart] : []), PAGE)
        .all<LigneVeille>();
      for (const l of results) {
        if (r.examines >= LOT_VEILLE) {
          r.lotPlein = true;
          return r;
        }
        r.examines++;
        apres = l.id;
        if (!entreEnVeille(l, maintenant)) continue;
        let tous;
        try {
          tous = await ouAbsent(() => abonnementsDu(env, l.stripe_client!));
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
        if (mode === "a-vide") {
          r.veilles.push(l.id);
          continue;
        }
        // Seul un avis vraiment parti remet le compte à zéro : un refus ou un compte qui a bougé ne dit rien de l'envoi.
        const issue = await poser(env, l, maintenant, r);
        if (issue === "echec") echecsDeSuite++;
        else if (issue === "envoye") echecsDeSuite = 0;
        if (echecsDeSuite >= ECHECS_MAX) return r;
      }
      if (results.length < PAGE) break;
    }
  }
  return r;
}

/** Un identifiant au hasard, de la forme de ceux des titulaires (« t_ » et 32 chiffres hexadécimaux). */
export function departAuHasard(): string {
  return `t_${[...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

/** Poser la veille, relue au moment d'écrire, puis l'avis par l'instance ; un refus ou un échec retire la veille. */
async function poser(env: Env, l: LigneVeille, maintenant: number, r: Rapport): Promise<"envoye" | "deja" | "refuse" | "echec" | "bouge"> {
  const pris = await env.ANNUAIRE.prepare(`UPDATE titulaires SET veille_le = ? WHERE id = ? AND sans_le = ? AND vu_le IS ? AND ${CANDIDAT}`)
    .bind(maintenant, l.id, l.sans_le, l.vu_le)
    .run();
  // Le compte a bougé depuis la lecture (une visite, un abonnement, une coupure) : rien.
  if (!pris.meta.changes) return "bouge";
  let issue: "envoye" | "deja" | "refuse" | "echec";
  try {
    const moi = await instanceDe(env, l.id, l.zone);
    issue = await moi.avisVeille({ sansLe: l.sans_le!, effacementLe: effacementLe(l) });
  } catch {
    issue = "echec";
  }
  if (issue === "envoye" || issue === "deja") {
    r.veilles.push(l.id);
    return issue;
  }
  await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = NULL WHERE id = ? AND veille_le = ?").bind(l.id, maintenant).run();
  (issue === "refuse" ? r.refuses : r.echecs).push(l.id);
  return issue;
}

/** Le passage du cron : une ligne de journal, des nombres seulement. */
export async function passageDuJour(env: Env, maintenant = Date.now()): Promise<void> {
  const mode = modeVeille(env);
  if (mode === "fermee") return;
  const r = await passage(env, maintenant, mode);
  console.log(
    JSON.stringify({
      porte: "veille",
      mode,
      examines: r.examines,
      veilles: r.veilles.length,
      vivants: r.vivants.length,
      refuses: r.refuses.length,
      echecs: r.echecs.length,
      lotPlein: r.lotPlein,
      panneStripe: r.panneStripe,
    }),
  );
}
