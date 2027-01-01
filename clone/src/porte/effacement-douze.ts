// L'effacement à douze mois sans retour (conditions, section 11 ; E9, deuxième pièce) : « Après une résiliation, votre compte
// reste ouvert sans abonnement : après 30 jours sans visite, le clone se met en veille ; au bout de 11 mois, nous vous
// écrivons ; au bout de 12 mois sans retour, tout est effacé. » Ce passage EFFACE DES COMPTES : l'effacement ne revient pas.
//
// Un passage par jour (le troisième cron de wrangler.jsonc), fermé par défaut (EFFACEMENT) : « a-vide » ne fait que compter ce
// qu'il effacerait, « ouverte » efface. La route de l'administration (GET /interne/admin/effacement-douze-mois) le joue toujours
// à vide, et rend la liste des comptes qu'il effacerait : c'est elle qu'on lit en production avant toute ouverture.
//
// Un compte né en paiement réel et jamais abonné suit le même chemin, son délai compté depuis sa naissance (src/porte/veille.ts).
//
// AVANT D'OUVRIR : le compte de la console (l'adresse, la connexion) n'est pas effacé par ce passage, qui n'a aucun moyen de
// le joindre. La console le ferme elle-même (`fermerComptesEffaces`, console/src/lib/admin/comptes.ts), en lisant ici les
// effacements finis (`effacesFinis`), derrière son propre drapeau, FERMETURE_EFFACES, fermé par défaut. Tant qu'il n'est pas
// « ouverte », « tout est effacé » n'est pas vrai, et EFFACEMENT reste fermé. L'ordre complet : docs/clone-agent/26-paiement.md,
// « Les comptes sans abonnement ».
//
// Ce qu'un compte doit être pour être effacé, tout relu au moment d'agir, aucune marque ne suffisant seule :
// - dans l'annuaire (`CANDIDAT`) : actif, non coupé, sans abonnement, en paiement réel, une fin d'abonnement datée (`sans_le`)
//   ou la preuve qu'il n'y en a jamais eu, en veille pour ce délai, l'avis des onze mois marqué pour lui, aucune visite depuis la
//   veille ; et douze mois depuis le dernier signe de vie (`effacementLe`, comme l'ont annoncé les deux avis), un mois au moins
//   depuis l'avis ;
// - chez Stripe : tous les abonnements du client relus, aucun dans `BLOQUANTS`, et aucun du tout, même fini, pour un compte sans
//   date ; un client inconnu de Stripe est laissé ; sans client, rien à relire ;
// - dans l'instance (`Titulaire.accordEffacement`, lecture seule) : sans abonnement, l'avis des onze mois envoyé pour le même
//   délai et la même absence, le jour annoncé passé, aucune connexion ni aucun événement depuis le dernier signe de vie, aucun
//   accès offert ou retiré depuis la fin de l'abonnement ; pour un compte sans date, aucune trace d'un abonnement ni d'un accès
//   offert, jamais ;
// - puis la première écriture : `etat = 'efface'` sur les MÊMES valeurs relues (`INCHANGE`, `veille_le`, `avis_effacement_le`)
//   et sur `CANDIDAT`, `changes` vérifié. Une visite, un paiement, une coupure entre la lecture et l'écriture : rien. Cette
//   écriture coupe aussi toutes les sessions (seule une ligne `actif` en ouvre une).
//
// Ensuite seulement, ce qui ne revient pas, par le chemin de l'effacement que le titulaire demande lui-même : les abonnements
// arrêtés et le client effacé chez Stripe (`paiement.arreterPourEffacement`), puis l'instance vidée (`Titulaire.effacer`), puis
// le parrainage, l'empreinte du courriel et les dates de l'annuaire. Juste après la fermeture (« a-relire ») et avant tout cela,
// l'instance est relue une seconde fois : un refus rouvre la ligne telle quelle (rien d'autre n'a encore changé), un accord la
// marque « decidee » (`confirmer`). Un passage interrompu avant cette marque laisse une ligne relue au passage suivant
// (`A_RELIRE`) ; après, une ligne que le passage suivant finit sans relire (`A_FINIR`), sauf coupée par l'équipe entre-temps.
//
// Une visite qui arrive après la première écriture trouve un compte fermé. Ce qui n'est pas couvert, faute de verrou commun à
// l'annuaire et à l'instance : une requête déjà en vol pendant ces quelques secondes (une visite, un accès offert) ; un
// événement de Stripe reçu pendant la fermeture est ignoré, et un abonnement créé à la main entre la fermeture et la fin serait
// arrêté avec le reste (comme pour l'effacement demandé par le titulaire).

import * as pont from "./pont";
import type { Env } from "../env";
import { instanceDe } from "./instances";
import * as paiement from "./paiement";
import * as parrainage from "./parrainage";
import * as dictee from "./dictee";
import * as quotaPortrait from "./quota-portrait";
import { cleEnOrdre, modeVoulu, moisApres, PanneStripe } from "./stripe";
import {
  abonnementsDe,
  BLOQUANTS,
  COLONNES as COLONNES_VEILLE,
  CONCERNE,
  concerne,
  departAuHasard,
  DEPUIS,
  depuisLe,
  effacementLe,
  INCHANGE,
  valeursLues,
} from "./veille";
import type { LigneAvis } from "./effacement";

const JOUR = 86_400_000;
/**
 * Le tri de l'annuaire, avant le calcul exact : douze mois durent au moins 365 jours. 360 laisse de la marge ; seul
 * `doitEffacer` décide.
 */
const EFFACEMENT_JOURS_AU_MOINS = 360;
/** Le tri de l'annuaire sur l'avis : un mois dure au moins 28 jours ; seul `doitEffacer` décide. */
const AVIS_AU_MOINS_JOURS = 28;
/** Un mois au moins entre l'avis et l'effacement (la date annoncée l'est toujours : src/porte/veille.ts, annonceLe). */
const AVIS_AVANT_EFFACEMENT_MOIS = 1;
/**
 * Les comptes examinés au plus par passage : une lecture chez Stripe chacun, et pour chaque effacement une dizaine d'appels de
 * plus (Stripe, l'instance, les retraits d'accès chez les éditeurs). Peu à la fois : le reste attend le lendemain.
 */
export const LOT_EFFACEMENT = 20;
const PAGE = 20;
/** Autant d'effacements en échec à la suite, sans un seul réussi entre eux : quelque chose est en panne, le passage s'arrête. */
const ECHECS_MAX = 3;
/** Le cron de ce passage (wrangler.jsonc), à part des deux autres : chacun garde ses lectures chez Stripe. */
export const CRON_EFFACEMENT = "7 4 * * *";

export type ModeEffacement = "fermee" | "a-vide" | "ouverte";
/** « fermee » sauf « a-vide » ou « ouverte » écrits tels quels. */
export const modeEffacement = (env: Env): ModeEffacement =>
  env.EFFACEMENT === "a-vide" || env.EFFACEMENT === "ouverte" ? env.EFFACEMENT : "fermee";

/** Ce compte peut-il être effacé à `maintenant` ? Tout ce que l'annuaire seul peut dire ; Stripe et l'instance suivent. */
export function doitEffacer(l: LigneAvis, maintenant: number): boolean {
  const depuis = depuisLe(l);
  if (!concerne(l) || depuis > maintenant) return false;
  // En veille pour ce délai, aucune visite depuis.
  if (l.veille_le === null || l.veille_le < depuis || l.veille_le > maintenant) return false;
  if (l.vu_le !== null && l.vu_le > l.veille_le) return false;
  // Averti pour ce délai, après la veille, et il y a au moins un mois.
  if (l.avis_effacement_le === null || l.avis_effacement_le < depuis || l.avis_effacement_le < l.veille_le) return false;
  if (maintenant < moisApres(l.avis_effacement_le, AVIS_AVANT_EFFACEMENT_MOIS)) return false;
  return maintenant >= effacementLe(l);
}

export type Rapport = {
  mode: ModeEffacement;
  /** Examinés : candidats de l'annuaire. */
  examines: number;
  /** Effacés (ou qui le seraient, à vide). */
  effaces: string[];
  /** Un abonnement vivant chez Stripe alors que l'annuaire dit `sans` : laissés, l'annuaire est en retard. */
  vivants: string[];
  /**
   * L'instance refuse (avec sa raison), le client est inconnu de Stripe (« stripe-inconnu »), ou un compte sans date y a un
   * abonnement, même fini (« stripe-abonnement ») : laissés.
   */
  refuses: { id: string; raison: string }[];
  /** Le compte a bougé entre la lecture et la première écriture : laissés. */
  bouges: string[];
  /** Fermés dans l'annuaire, mais l'effacement n'est pas allé au bout : le passage suivant le finit. */
  echecs: string[];
  /** Lignes fermées par un passage interrompu avant la seconde relecture : relues, puis confirmées ou rouvertes. */
  aRelire: string[];
  /** Décidés puis coupés par l'équipe : laissés fermés, jamais finis ; à regarder à la main. */
  bloquees: string[];
  /** Effacements interrompus par un passage d'avant, à finir. */
  aFinir: string[];
  /** Ceux d'entre eux finis par ce passage (en « ouverte »), à part de `effaces`. */
  finis: string[];
  /** Plus de LOT_EFFACEMENT candidats : le reste attend. */
  lotPlein: boolean;
  /** Stripe en panne : le passage s'arrête là. */
  panneStripe: boolean;
};

const COLONNES = `${COLONNES_VEILLE}, avis_effacement_le`;
/**
 * Ce qu'un compte doit être pour être effacé, relu à la lecture ET à la première écriture. Une constante à part, comme celles
 * de la veille et de l'avis : elle LIT `statut`, et le garde des écritures de `statut` (outils/ecritures-statut.test.mjs) ne voit
 * que celles qui l'écrivent.
 */
const CANDIDAT =
  `${CONCERNE} AND veille_le IS NOT NULL AND veille_le >= ${DEPUIS} AND (vu_le IS NULL OR vu_le <= veille_le) ` +
  `AND avis_effacement_le IS NOT NULL AND avis_effacement_le >= ${DEPUIS} AND avis_effacement_le >= veille_le`;
/**
 * L'effacement n'est pas allé au bout : `finir` retire le client de Stripe et remplace l'empreinte du courriel par la même
 * écriture, la dernière. Un compte jamais abonné n'a pas toujours de client : l'empreinte seule le dit alors. L'exact contraire
 * de ce que `FINI` exige.
 */
const PAS_FINI = "(stripe_client IS NOT NULL OR empreinte_courriel <> 'efface:' || id)";
/** Une ligne fermée et décidée par ce passage, dont l'effacement n'est pas allé au bout : à finir. */
const A_FINIR = `etat = 'efface' AND efface_etape = 'decidee' AND ${PAS_FINI} AND coupe = 0`;
/** Une ligne fermée dont la seconde relecture de l'instance n'a pas abouti (passage interrompu) : à relire, puis confirmer ou rouvrir. */
const A_RELIRE = "etat = 'efface' AND efface_etape = 'a-relire'";
/** Une ligne décidée que l'équipe a coupée entre-temps : jamais finie par ce passage, montrée dans le rapport. */
const BLOQUEES = `etat = 'efface' AND efface_etape = 'decidee' AND ${PAS_FINI} AND coupe <> 0`;
/** Une heure : une ligne fermée plus récente est peut-être encore relue par un autre passage, elle n'est pas reprise. */
const RELIRE_APRES = 3_600_000;

/**
 * Un passage : d'abord les effacements interrompus, finis ; puis les candidats de l'annuaire, parcourus par identifiant depuis un
 * point tiré au hasard puis repris au début (comme la veille), chacun relu chez Stripe et par l'instance, puis fermé et effacé.
 * `mode` peut être forcé à « a-vide » (la route de l'administration). `depart` : pour les essais.
 */
export async function passage(env: Env, maintenant = Date.now(), mode: ModeEffacement = modeEffacement(env), depart = departAuHasard()): Promise<Rapport> {
  const r: Rapport = { mode, examines: 0, effaces: [], vivants: [], refuses: [], bouges: [], echecs: [], bloquees: [], aRelire: [], aFinir: [], finis: [], lotPlein: false, panneStripe: false };
  if (mode === "fermee" || modeVoulu(env) !== "reel" || !cleEnOrdre(env)) return r;
  let echecsDeSuite = 0;
  const { results: bloquees } = await env.ANNUAIRE.prepare(`SELECT id FROM titulaires WHERE ${BLOQUEES} ORDER BY id LIMIT 100`).all<{ id: string }>();
  r.bloquees = bloquees.map((b) => b.id);
  const { results: aRelire } = await env.ANNUAIRE.prepare(`SELECT ${COLONNES} FROM titulaires WHERE ${A_RELIRE} AND efface_le < ? ORDER BY id LIMIT ?`)
    .bind(maintenant - RELIRE_APRES, LOT_EFFACEMENT)
    .all<LigneAvis>();
  for (const l of aRelire) {
    r.aRelire.push(l.id);
    if (mode !== "ouverte") continue;
    if ((await confirmer(env, l, maintenant, r)) !== "confirme") continue;
    const fait = await finir(env, l.id, l.zone, r);
    if (fait === "panne-stripe") return r;
    if (fait === "fini") r.effaces.push(l.id);
  }
  const { results: interrompus } = await env.ANNUAIRE.prepare(`SELECT id, zone FROM titulaires WHERE ${A_FINIR} ORDER BY id LIMIT ?`)
    .bind(LOT_EFFACEMENT)
    .all<{ id: string; zone: string }>();
  // Leurs échecs ne comptent pas dans ECHECS_MAX : un compte qui ne se finit pas (un retour armé) n'arrête pas les autres.
  for (const l of interrompus) {
    r.aFinir.push(l.id);
    if (mode !== "ouverte") continue;
    const fait = await finir(env, l.id, l.zone, r);
    if (fait === "panne-stripe") return r;
    if (fait === "fini") r.finis.push(l.id);
  }
  const seuil = maintenant - EFFACEMENT_JOURS_AU_MOINS * JOUR;
  for (const tour of [0, 1] as const) {
    let apres = tour === 0 ? depart : "";
    for (;;) {
      const { results } = await env.ANNUAIRE.prepare(
        `SELECT ${COLONNES} FROM titulaires WHERE ${CANDIDAT} AND ${DEPUIS} <= ? AND (vu_le IS NULL OR vu_le <= ?) AND avis_effacement_le <= ? ` +
          `AND id > ?${tour === 1 ? " AND id <= ?" : ""} ORDER BY id LIMIT ?`,
      )
        .bind(seuil, seuil, maintenant - AVIS_AU_MOINS_JOURS * JOUR, apres, ...(tour === 1 ? [depart] : []), PAGE)
        .all<LigneAvis>();
      for (const l of results) {
        if (r.examines >= LOT_EFFACEMENT) {
          r.lotPlein = true;
          return r;
        }
        r.examines++;
        apres = l.id;
        if (!doitEffacer(l, maintenant)) continue;
        let tous;
        try {
          tous = await abonnementsDe(env, l);
        } catch (e) {
          if (!(e instanceof PanneStripe)) throw e;
          r.panneStripe = true;
          return r;
        }
        if (tous === null) {
          r.refuses.push({ id: l.id, raison: "stripe-inconnu" });
          continue;
        }
        if (tous.some((s) => BLOQUANTS.has(s.status))) {
          r.vivants.push(l.id);
          continue;
        }
        // Sans date dans l'annuaire, un abonnement même fini chez Stripe : laissé, comme à la veille.
        if (l.sans_le === null && tous.length) {
          r.refuses.push({ id: l.id, raison: "stripe-abonnement" });
          continue;
        }
        // Cent abonnements : la liste de Stripe est peut-être coupée, un vivant pourrait manquer.
        if (tous.length >= 100) {
          r.refuses.push({ id: l.id, raison: "stripe-trop" });
          continue;
        }
        const accord = await accordDe(env, l, maintenant);
        if (!accord.accord) {
          r.refuses.push({ id: l.id, raison: accord.raison });
          continue;
        }
        if (mode === "a-vide") {
          r.effaces.push(l.id);
          continue;
        }
        const ferme = await env.ANNUAIRE.prepare(
          `UPDATE titulaires SET etat = 'efface', efface_le = ?, efface_etape = 'a-relire' WHERE ${INCHANGE} AND veille_le = ? AND avis_effacement_le = ? AND ${CANDIDAT}`,
        )
          .bind(Date.now(), ...valeursLues(l), l.veille_le, l.avis_effacement_le)
          .run();
        if (!ferme.meta.changes) {
          r.bouges.push(l.id);
          continue;
        }
        if ((await confirmer(env, l, maintenant, r)) !== "confirme") continue;
        console.log(JSON.stringify({ porte: "effacement-douze-mois", titulaire: l.id }));
        const fait = await finir(env, l.id, l.zone, r);
        if (fait === "panne-stripe") return r;
        if (fait === "fini") r.effaces.push(l.id);
        echecsDeSuite = fait === "fini" ? 0 : echecsDeSuite + 1;
        if (echecsDeSuite >= ECHECS_MAX) return r;
      }
      if (results.length < PAGE) break;
    }
  }
  return r;
}

/**
 * La seconde relecture de l'instance, ligne fermée : un accès offert ou une coupure écrits dans l'instance entre-temps (l'annuaire
 * suit après) se voient ici. Accord : la décision est marquée (« decidee »), et seulement alors un passage interrompu pourra
 * finir sans relire. Refus : la ligne est rouverte telle quelle (rien d'autre n'a changé) ; une panne de la réouverture la laisse
 * « a-relire », relue au passage suivant, jamais finie. Deux passages en même temps : une seule des deux écritures prend.
 */
async function confirmer(env: Env, l: LigneAvis, maintenant: number, r: Rapport): Promise<"confirme" | "rouvert" | "perdu"> {
  const encore = await accordDe(env, l, maintenant);
  try {
    if (encore.accord) {
      const pris = await env.ANNUAIRE.prepare("UPDATE titulaires SET efface_etape = 'decidee' WHERE id = ? AND etat = 'efface' AND efface_etape = 'a-relire'")
        .bind(l.id)
        .run();
      if (pris.meta.changes) return "confirme";
      r.bouges.push(l.id);
      return "perdu";
    }
    const rouvert = await env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'actif', efface_le = NULL, efface_etape = NULL WHERE id = ? AND etat = 'efface' AND efface_etape = 'a-relire'")
      .bind(l.id)
      .run();
    // Rien rouvert : un autre passage a décidé entre-temps, ce refus n'a rien empêché.
    if (!rouvert.meta.changes) {
      r.bouges.push(l.id);
      return "perdu";
    }
    r.refuses.push({ id: l.id, raison: encore.raison });
    return "rouvert";
  } catch {
    r.echecs.push(l.id);
    return "perdu";
  }
}

/**
 * L'accord de l'instance (lecture seule) ; une instance en panne vaut refus. `jamais` se lit sur la date seule : dès que le délai
 * part de la naissance, l'instance doit prouver qu'il n'y a jamais eu d'abonnement.
 */
async function accordDe(env: Env, l: LigneAvis, maintenant: number): Promise<{ accord: true } | { accord: false; raison: string }> {
  try {
    const moi = await instanceDe(env, l.id, l.zone);
    return await moi.accordEffacement({ sansLe: depuisLe(l), vuLe: l.vu_le, effacementLe: effacementLe(l), maintenant, jamais: l.sans_le === null });
  } catch {
    return { accord: false, raison: "instance-en-panne" };
  }
}

/**
 * Finir l'effacement d'une ligne déjà fermée (`etat = 'efface'`) : Stripe, l'instance, puis l'annuaire. Rejouable : chaque étape
 * tient un second passage (un client déjà effacé chez Stripe est absent, une instance vide le reste).
 */
async function finir(env: Env, id: string, zone: string, r: Rapport): Promise<"fini" | "echec" | "panne-stripe"> {
  try {
    await paiement.arreterPourEffacement(env, id, "efface");
  } catch (e) {
    console.log(JSON.stringify({ porte: "effacement-douze-echec", etape: "stripe", genre: e instanceof Error ? e.name : "inconnue" }));
    r.echecs.push(id);
    if (e instanceof PanneStripe) {
      r.panneStripe = true;
      return "panne-stripe";
    }
    return "echec";
  }
  try {
    // Relue juste avant de vider l'instance : toujours décidée, et pas coupée par l'équipe depuis la lecture du lot.
    const encore = await env.ANNUAIRE.prepare("SELECT 1 AS x FROM titulaires WHERE id = ? AND etat = 'efface' AND efface_etape = 'decidee' AND coupe = 0")
      .bind(id)
      .first();
    if (!encore) throw new Error("effacement : ligne non décidée");
    await (await instanceDe(env, id, zone)).effacer();
    await env.ANNUAIRE.batch([
      env.ANNUAIRE.prepare(
        "UPDATE titulaires SET empreinte_courriel = 'efface:' || id, stripe_client = NULL, abonnement = NULL, vu_le = NULL, sans_le = NULL, veille_le = NULL, avis_effacement_le = NULL WHERE id = ? AND etat = 'efface' AND efface_etape = 'decidee'",
      ).bind(id),
      ...parrainage.aEffacer(env, id),
      ...dictee.aEffacer(env, id),
      ...quotaPortrait.aEffacer(env, id),
      ...pont.aEffacer(env, id),
    ]);
  } catch (e) {
    console.log(JSON.stringify({ porte: "effacement-douze-echec", etape: "instance", genre: e instanceof Error ? e.name : "inconnue" }));
    r.echecs.push(id);
    return "echec";
  }
  return "fini";
}

/**
 * Un effacement fini par ce passage : décidé, puis le client de Stripe retiré (s'il y en avait un) et l'empreinte remplacée, par
 * la même écriture (`finir`). Aucune route ne rouvre une telle ligne : c'est un état final.
 */
const FINI = "etat = 'efface' AND efface_etape = 'decidee' AND stripe_client IS NULL AND empreinte_courriel = 'efface:' || id";
/** Les effacements finis rendus par page (`effacesFinis`). */
export const PAGE_FINIS = 500;

/**
 * Les titulaires dont l'effacement est fini (`FINI`) et décidé à `depuis` ou après (`efface_le`, en ms), par ordre
 * d'identifiant, après `apres` : la console y retrouve les comptes à fermer chez elle (l'adresse, la connexion), que ce passage
 * n'a aucun moyen de joindre (E9, troisième pièce). Lecture seule. `le` : l'instant de la décision, que la console compare à la
 * dernière connexion qu'elle a vue. `suite` : l'identifiant à donner pour la page suivante, ou null à la dernière. Une ligne
 * seulement fermée (« a-relire »), une ligne décidée mais pas finie (interrompue, ou coupée par l'équipe) n'y sont jamais.
 */
export async function effacesFinis(env: Env, apres = "", depuis = 0, page = PAGE_FINIS): Promise<{ effaces: { titulaire: string; le: number }[]; suite: string | null }> {
  const { results } = await env.ANNUAIRE.prepare(`SELECT id, efface_le FROM titulaires WHERE ${FINI} AND efface_le >= ? AND id > ? ORDER BY id LIMIT ?`)
    .bind(depuis, apres, page)
    .all<{ id: string; efface_le: number }>();
  const effaces = results.map((l) => ({ titulaire: l.id, le: l.efface_le }));
  return { effaces, suite: effaces.length === page ? effaces[effaces.length - 1].titulaire : null };
}

/** Le passage du cron : une ligne de journal, des nombres seulement. */
export async function passageDuJour(env: Env, maintenant = Date.now()): Promise<void> {
  const mode = modeEffacement(env);
  // Hors de « ouverte », une ligne fermée par un passage interrompu avant sa seconde relecture ne serait jamais relue : elle est
  // rouverte telle quelle (rien n'a été effacé). Seul le cron le fait, jamais la route de l'administration, qui n'écrit rien.
  if (mode !== "ouverte") {
    const r = await env.ANNUAIRE.prepare(`UPDATE titulaires SET etat = 'actif', efface_le = NULL, efface_etape = NULL WHERE ${A_RELIRE} AND efface_le < ?`)
      .bind(maintenant - RELIRE_APRES)
      .run();
    if (r.meta.changes) console.log(JSON.stringify({ porte: "effacement-douze-rouverts", n: r.meta.changes }));
  }
  if (mode === "fermee") return;
  const r = await passage(env, maintenant, mode);
  console.log(
    JSON.stringify({
      porte: "effacement-douze",
      mode,
      examines: r.examines,
      effaces: r.effaces.length,
      vivants: r.vivants.length,
      refuses: r.refuses.length,
      bouges: r.bouges.length,
      echecs: r.echecs.length,
      aRelire: r.aRelire.length,
      bloquees: r.bloquees.length,
      aFinir: r.aFinir.length,
      finis: r.finis.length,
      lotPlein: r.lotPlein,
      panneStripe: r.panneStripe,
    }),
  );
}
