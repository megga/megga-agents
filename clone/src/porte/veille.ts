// La veille d'un compte sans abonnement (conditions, section 11 ; E8, deuxième pièce) : « Après une résiliation, votre compte
// reste ouvert sans abonnement : après 30 jours sans visite, le clone se met en veille ; au bout de 11 mois, nous vous
// écrivons ; au bout de 12 mois sans retour, tout est effacé. » Cette pièce pose la veille et envoie son avis (a-veille) ;
// l'avis des onze mois (effacement.ts) et l'effacement (effacement-douze.ts) viennent après, et lisent `effacementLe` ci-dessous.
//
// Deux sortes de comptes sans abonnement, et deux départs du délai (`depuisLe`) :
// - celui dont un abonnement a pris fin : depuis cette fin (`sans_le`) ;
// - celui qui est né en paiement réel et n'a jamais été abonné (confidentialité, section 8 ; Julien, 22.12.2026) : depuis sa
//   naissance (`cree_le`). `sans_le` n'est jamais écrit pour lui : il reste la fin d'un abonnement.
// « Jamais abonné » se prouve (`JAMAIS_ABONNE` dans l'annuaire, aucun abonnement chez Stripe, aucune trace dans l'instance). Un
// compte sans date qui garde quelque part la trace d'un abonnement est laissé : sa date de fin n'est pas connue (0008).
//
// Ce que la veille change pour le clone : rien de plus que d'être sans abonnement, où il attend déjà. Elle se marque
// (`titulaires.veille_le`), s'annonce une fois, et tombe à la première visite.
//
// Un passage par jour (le cron de wrangler.jsonc), fermé par défaut (VEILLE) : « a-vide » ne fait que compter ce qu'il ferait,
// « ouverte » agit. Rien n'est jamais effacé ici.
//
// Les exigences de migrations/0008_veille.sql, pour chaque compte : `statut = 'sans'`, le paiement réel, un départ connu, les
// visites comptées, et TOUS ses abonnements relus chez Stripe avant d'écrire (un événement perdu laisse `sans` sur un compte
// abonné). Puis l'instance confirme qu'elle est sans abonnement (ni offert, ni essai, ni pause) avant d'écrire au titulaire.

import type { Env } from "../env";
import { instanceDe } from "./instances";
import { abonnementsDu, cleEnOrdre, modeVoulu, moisApres, ouAbsent, PanneStripe, VIVANTS } from "./stripe";

/**
 * Les abonnements qui empêchent la veille : les vivants, et ceux qui peuvent le redevenir sans nouvelle résiliation (un
 * premier paiement en attente, une pause chez Stripe). Ensemble local : `VIVANTS` sert ailleurs, et n'est pas touché.
 */
export const BLOQUANTS = new Set([...VIVANTS, "incomplete", "paused"]);

const JOUR = 86_400_000;
/** Trente jours sans visite après la fin de l'abonnement, ou la naissance d'un compte jamais abonné : la veille. */
export const VEILLE_JOURS = 30;
/** Le cron de ce passage (wrangler.jsonc). */
export const CRON_VEILLE = "17 3 * * *";
/** Douze mois sans retour : l'effacement (annoncé dans l'avis de la veille, fait par src/porte/effacement-douze.ts). */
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
 * « En veille » se lit `statut = 'sans' AND veille_le >= DEPUIS` : une veille d'une résiliation passée (ou restée posée sur un
 * compte qui s'est réabonné sans visite) ne compte pas.
 */
export type LigneVeille = {
  id: string;
  zone: string;
  etat: string;
  coupe: number;
  statut: string | null;
  stripe_mode: string | null;
  stripe_client: string | null;
  abonnement: string | null;
  offre: string;
  cree_le: number;
  sans_le: number | null;
  vu_le: number | null;
  veille_le: number | null;
};

/** De quoi compter le délai d'un compte : la fin de son abonnement, ou sa naissance s'il n'a pas de date. */
export type Repere = { vu_le: number | null } & ({ sans_le: number } | { sans_le: null; cree_le: number });

/** Le départ du délai : la fin de l'abonnement, ou la naissance d'un compte jamais abonné (`DEPUIS` dans l'annuaire). */
export const depuisLe = (l: Repere): number => (l.sans_le === null ? l.cree_le : l.sans_le);

/** Un abonnement réel a pris fin, à une date connue. */
const ancienAbonne = (l: LigneVeille): boolean => l.stripe_mode === "reel" && !!l.stripe_client && l.sans_le !== null;

/**
 * Né en paiement réel et jamais abonné, pour l'annuaire : ni date, ni abonnement, ni offre ; et soit aucun client chez Stripe,
 * soit un client réel (une page de paiement ouverte puis quittée). Un client de test, ou sans mode connu, dit une histoire
 * d'avant : laissé. `concerne` demande en plus `statut = 'sans'`, qu'un compte né avant le paiement réel n'a pas (NULL). Les
 * essais notés (`JAMAIS_ABONNE`), Stripe et l'instance suivent.
 */
const jamaisAbonne = (l: LigneVeille): boolean =>
  l.sans_le === null &&
  l.abonnement === null &&
  l.offre === "aucune" &&
  ((l.stripe_client === null && l.stripe_mode === null) || (!!l.stripe_client && l.stripe_mode === "reel"));

/** Un compte que les trois passages regardent : actif, non coupé, sans abonnement, et de l'une des deux sortes ci-dessus. */
export const concerne = (l: LigneVeille): boolean => l.etat === "actif" && l.coupe === 0 && l.statut === "sans" && (ancienAbonne(l) || jamaisAbonne(l));

/**
 * Le dernier signe de vie : le départ du délai (`depuisLe`), ou la dernière visite si elle est plus récente. `vu_le` est le
 * début du jour (UTC) de la visite : le jour entier compte, pour ne jamais compter trop tôt.
 */
export function dernierSigne(l: Repere): number {
  return Math.max(depuisLe(l), l.vu_le === null ? 0 : l.vu_le + JOUR);
}

/**
 * Le jour avant lequel rien ne s'efface : douze mois après le dernier signe de vie (« 12 mois sans retour »). L'avis de la
 * veille l'annonce (« garde tout jusqu'au ») ; une visite plus tard ne fait que le reculer. L'effacement (effacement-douze.ts)
 * compte de la même façon, et jamais avant la fin de ce jour dans le fuseau du titulaire.
 */
export const effacementLe = (l: Repere): number => moisApres(dernierSigne(l), EFFACEMENT_MOIS);

/**
 * La date que les deux e-mails (la veille, puis les onze mois) disent : douze mois après le dernier signe de vie, et au moins un
 * mois après l'e-mail. Un passage ouvert tard, sur un compte absent depuis plus d'un an, n'annonce jamais une date passée.
 */
export const annonceLe = (l: Repere, maintenant: number): number => Math.max(effacementLe(l), moisApres(maintenant, 1));

/** Ce compte entre-t-il en veille à `maintenant` ? Tout ce que l'annuaire seul peut dire ; Stripe et l'instance suivent. */
export function entreEnVeille(l: LigneVeille, maintenant: number): boolean {
  if (!concerne(l) || depuisLe(l) > maintenant) return false;
  // Une veille posée pour une résiliation passée ne compte plus ; une veille de celle-ci, si.
  if (l.veille_le !== null && l.veille_le >= depuisLe(l)) return false;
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
  /**
   * L'instance n'est pas sans abonnement (offert, essai, pause…), le client est introuvable chez Stripe, ou un compte sans date
   * a la trace d'un abonnement chez Stripe ou dans l'instance : laissés.
   */
  refuses: string[];
  /** L'avis n'est pas parti : la veille est retirée, le passage suivant réessaie. */
  echecs: string[];
  /** Plus de LOT_VEILLE candidats : le reste attend. */
  lotPlein: boolean;
  /** Stripe en panne : le passage s'arrête là. */
  panneStripe: boolean;
};

/** Les colonnes que les trois passages lisent ; l'avis et l'effacement y ajoutent `avis_effacement_le`. */
export const COLONNES = "id, zone, etat, coupe, statut, stripe_mode, stripe_client, abonnement, offre, cree_le, sans_le, vu_le, veille_le";
/** `depuisLe`, dans l'annuaire. */
export const DEPUIS = "COALESCE(sans_le, cree_le)";
/**
 * `jamaisAbonne`, dans l'annuaire, avec les essais notés (`essais`, 0005, tous modes compris) : un essai pris avec l'adresse du
 * compte est un abonnement qui a existé. Une adresse changée depuis n'y est plus retrouvée ; Stripe et l'instance le disent alors.
 */
const JAMAIS_ABONNE =
  "sans_le IS NULL AND abonnement IS NULL AND offre = 'aucune' " +
  "AND ((stripe_client IS NULL AND stripe_mode IS NULL) OR (stripe_client IS NOT NULL AND stripe_mode = 'reel')) " +
  "AND NOT EXISTS (SELECT 1 FROM essais WHERE essais.empreinte = titulaires.empreinte_courriel AND essais.titulaire = titulaires.id)";
/**
 * `concerne`, dans l'annuaire : le tronc des trois passages. Des constantes à part : ces conditions LISENT `statut`, et le garde
 * des écritures de `statut` (outils/ecritures-statut.test.mjs) ne doit voir que celles qui l'écrivent.
 */
export const CONCERNE =
  "etat = 'actif' AND coupe = 0 AND statut = 'sans' " +
  `AND ((stripe_mode = 'reel' AND stripe_client IS NOT NULL AND sans_le IS NOT NULL) OR (${JAMAIS_ABONNE}))`;
/**
 * Le compte tel qu'il a été lu, à redemander au moment d'écrire ; valeurs de `valeursLues`. Le client de Stripe en fait partie :
 * un client apparu depuis la lecture n'a pas été relu chez Stripe.
 */
export const INCHANGE = "id = ? AND sans_le IS ? AND cree_le = ? AND stripe_client IS ? AND vu_le IS ?";
export const valeursLues = (l: LigneVeille): [string, number | null, number, string | null, number | null] => [l.id, l.sans_le, l.cree_le, l.stripe_client, l.vu_le];
/** Ce qu'un compte doit être pour entrer en veille, relu à la lecture ET à l'écriture. */
const CANDIDAT = `${CONCERNE} AND (veille_le IS NULL OR veille_le < ${DEPUIS})`;

/** Tous les abonnements d'un compte chez Stripe ; aucun s'il n'y a pas de client, null si Stripe ne connaît pas ce client. */
export const abonnementsDe = async (env: Env, l: LigneVeille) => (l.stripe_client === null ? [] : ouAbsent(() => abonnementsDu(env, l.stripe_client!)));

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
        `SELECT ${COLONNES} FROM titulaires WHERE ${CANDIDAT} AND ${DEPUIS} <= ? AND (vu_le IS NULL OR vu_le <= ?) ` +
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
        // Sans date dans l'annuaire, un abonnement même fini chez Stripe : la date de sa fin n'est pas connue, le compte est laissé.
        if (l.sans_le === null && tous.length) {
          r.refuses.push(l.id);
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
  const pris = await env.ANNUAIRE.prepare(`UPDATE titulaires SET veille_le = ? WHERE ${INCHANGE} AND ${CANDIDAT}`)
    .bind(maintenant, ...valeursLues(l))
    .run();
  // Le compte a bougé depuis la lecture (une visite, un abonnement, une coupure) : rien.
  if (!pris.meta.changes) return "bouge";
  let issue: "envoye" | "deja" | "refuse" | "echec";
  try {
    const moi = await instanceDe(env, l.id, l.zone);
    issue = await moi.avisVeille({ sansLe: depuisLe(l), effacementLe: annonceLe(l, maintenant), jamais: l.sans_le === null });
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
