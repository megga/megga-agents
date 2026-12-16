// L'effacement à douze mois sans retour (conditions, section 11 ; E9, deuxième pièce) : « Après une résiliation, votre compte
// reste ouvert sans abonnement : après 30 jours sans visite, le clone se met en veille ; au bout de 11 mois, nous vous
// écrivons ; au bout de 12 mois sans retour, tout est effacé. » Ce passage EFFACE DES COMPTES : l'effacement ne revient pas.
//
// Un passage par jour (le troisième cron de wrangler.jsonc), fermé par défaut (EFFACEMENT) : « a-vide » ne fait que compter ce
// qu'il effacerait, « ouverte » efface. La route de l'administration (GET /interne/admin/effacement-douze-mois) le joue toujours
// à vide, et rend la liste des comptes qu'il effacerait : c'est elle qu'on lit en production avant toute ouverture.
//
// AVANT D'OUVRIR : le compte de la console (l'adresse, la connexion) n'est pas effacé par ce passage, qui n'a aucun moyen de
// le joindre. La ligne fermée (`etat = 'efface'`, migration 0011) permet à la console de retrouver les comptes à fermer : tant
// que la console ne le fait pas, « tout est effacé » n'est pas vrai, et le drapeau reste fermé.
//
// Ce qu'un compte doit être pour être effacé, tout relu au moment d'agir, aucune marque ne suffisant seule :
// - dans l'annuaire (`CANDIDAT`) : actif, non coupé, sans abonnement, en paiement réel, une fin d'abonnement datée (`sans_le`),
//   en veille pour cette résiliation, l'avis des onze mois marqué pour elle, aucune visite depuis la veille ; et douze mois
//   depuis le dernier signe de vie (`effacementLe`, comme l'ont annoncé les deux avis), un mois au moins depuis l'avis ;
// - chez Stripe : tous les abonnements du client relus, aucun dans `BLOQUANTS` ; un client inconnu de Stripe est laissé ;
// - dans l'instance (`Titulaire.accordEffacement`, lecture seule) : sans abonnement, l'avis des onze mois envoyé pour la même
//   résiliation et la même absence, le jour annoncé passé, aucune connexion ni aucun événement depuis le dernier signe de vie,
//   aucun accès offert ou retiré depuis la fin de l'abonnement ;
// - puis la première écriture : `etat = 'efface'` sur les MÊMES valeurs relues (`sans_le`, `vu_le`, `veille_le`,
//   `avis_effacement_le`) et sur `CANDIDAT`, `changes` vérifié. Une visite, un paiement, une coupure entre la lecture et
//   l'écriture : rien. Cette écriture coupe aussi toutes les sessions (seule une ligne `actif` en ouvre une).
//
// Ensuite seulement, ce qui ne revient pas, par le chemin de l'effacement que le titulaire demande lui-même : les abonnements
// arrêtés et le client effacé chez Stripe (`paiement.arreterPourEffacement`), puis l'instance vidée (`Titulaire.effacer`), puis
// le parrainage et l'empreinte du courriel. Une panne au milieu laisse la ligne fermée : le passage suivant finit le travail
// (`A_FINIR`), sans rien relire, la décision étant prise.
//
// Une visite qui arrive après la première écriture trouve un compte fermé. Reste une fenêtre étroite, entre l'accord de
// l'instance et la première écriture : un accès offert dont l'écriture dans l'annuaire échoue à ce moment précis.

import type { Env } from "../env";
import { instanceDe } from "./instances";
import * as paiement from "./paiement";
import * as parrainage from "./parrainage";
import { abonnementsDu, cleEnOrdre, modeVoulu, moisApres, ouAbsent, PanneStripe } from "./stripe";
import { BLOQUANTS, departAuHasard, effacementLe } from "./veille";
import type { LigneAvis } from "./effacement";

const JOUR = 86_400_000;
/**
 * Le tri de l'annuaire, avant le calcul exact : douze mois durent au moins 365 jours. 360 laisse de la marge ; seul
 * `doitEffacer` décide.
 */
const EFFACEMENT_JOURS_AU_MOINS = 360;
/** Un mois au moins entre l'avis et l'effacement (la date annoncée l'est toujours : src/porte/effacement.ts, annonceLe). */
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
  if (l.etat !== "actif" || l.coupe !== 0 || l.statut !== "sans" || l.stripe_mode !== "reel" || !l.stripe_client) return false;
  if (l.sans_le === null || l.sans_le > maintenant) return false;
  // En veille pour cette résiliation, aucune visite depuis.
  if (l.veille_le === null || l.veille_le < l.sans_le || l.veille_le > maintenant) return false;
  if (l.vu_le !== null && l.vu_le > l.veille_le) return false;
  // Averti pour cette résiliation, après la veille, et il y a au moins un mois.
  if (l.avis_effacement_le === null || l.avis_effacement_le < l.sans_le || l.avis_effacement_le < l.veille_le) return false;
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
  /** L'instance refuse (avec sa raison), ou le client est inconnu de Stripe (« stripe-inconnu ») : laissés. */
  refuses: { id: string; raison: string }[];
  /** Le compte a bougé entre la lecture et la première écriture : laissés. */
  bouges: string[];
  /** Fermés dans l'annuaire, mais l'effacement n'est pas allé au bout : le passage suivant le finit. */
  echecs: string[];
  /** Effacements interrompus par un passage d'avant, à finir (finis, en « ouverte »). */
  aFinir: string[];
  /** Plus de LOT_EFFACEMENT candidats : le reste attend. */
  lotPlein: boolean;
  /** Stripe en panne : le passage s'arrête là. */
  panneStripe: boolean;
};

const COLONNES = "id, zone, etat, coupe, statut, stripe_mode, stripe_client, sans_le, vu_le, veille_le, avis_effacement_le";
/**
 * Ce qu'un compte doit être pour être effacé, relu à la lecture ET à la première écriture. Une constante à part, comme celles
 * de la veille et de l'avis : elle LIT `statut`, et le garde des écritures de `statut` (outils/ecritures-statut.test.mjs) ne voit
 * que celles qui l'écrivent.
 */
const CANDIDAT =
  "etat = 'actif' AND coupe = 0 AND statut = 'sans' AND stripe_mode = 'reel' AND stripe_client IS NOT NULL AND sans_le IS NOT NULL " +
  "AND veille_le IS NOT NULL AND veille_le >= sans_le AND (vu_le IS NULL OR vu_le <= veille_le) " +
  "AND avis_effacement_le IS NOT NULL AND avis_effacement_le >= sans_le AND avis_effacement_le >= veille_le";
/** Une ligne fermée par ce passage dont l'effacement n'est pas allé au bout : l'empreinte n'a pas encore été remplacée. */
const A_FINIR = "etat = 'efface' AND efface_le IS NOT NULL AND empreinte_courriel NOT LIKE 'efface:%'";

/**
 * Un passage : d'abord les effacements interrompus, finis ; puis les candidats de l'annuaire, parcourus par identifiant depuis un
 * point tiré au hasard puis repris au début (comme la veille), chacun relu chez Stripe et par l'instance, puis fermé et effacé.
 * `mode` peut être forcé à « a-vide » (la route de l'administration). `depart` : pour les essais.
 */
export async function passage(env: Env, maintenant = Date.now(), mode: ModeEffacement = modeEffacement(env), depart = departAuHasard()): Promise<Rapport> {
  const r: Rapport = { mode, examines: 0, effaces: [], vivants: [], refuses: [], bouges: [], echecs: [], aFinir: [], lotPlein: false, panneStripe: false };
  if (mode === "fermee" || modeVoulu(env) !== "reel" || !cleEnOrdre(env)) return r;
  let echecsDeSuite = 0;
  const { results: interrompus } = await env.ANNUAIRE.prepare(`SELECT id, zone FROM titulaires WHERE ${A_FINIR} ORDER BY id LIMIT ?`)
    .bind(LOT_EFFACEMENT)
    .all<{ id: string; zone: string }>();
  for (const l of interrompus) {
    r.aFinir.push(l.id);
    if (mode !== "ouverte") continue;
    const fait = await finir(env, l.id, l.zone, r);
    if (fait === "panne-stripe") return r;
    echecsDeSuite = fait === "fini" ? 0 : echecsDeSuite + 1;
    if (echecsDeSuite >= ECHECS_MAX) return r;
  }
  const seuil = maintenant - EFFACEMENT_JOURS_AU_MOINS * JOUR;
  for (const tour of [0, 1] as const) {
    let apres = tour === 0 ? depart : "";
    for (;;) {
      const { results } = await env.ANNUAIRE.prepare(
        `SELECT ${COLONNES} FROM titulaires WHERE ${CANDIDAT} AND sans_le <= ? AND (vu_le IS NULL OR vu_le <= ?) ` +
          `AND id > ?${tour === 1 ? " AND id <= ?" : ""} ORDER BY id LIMIT ?`,
      )
        .bind(seuil, seuil, apres, ...(tour === 1 ? [depart] : []), PAGE)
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
          tous = await ouAbsent(() => abonnementsDu(env, l.stripe_client!));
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
        let accord;
        try {
          const moi = await instanceDe(env, l.id, l.zone);
          accord = await moi.accordEffacement({ sansLe: l.sans_le!, vuLe: l.vu_le, effacementLe: effacementLe(l), maintenant });
        } catch {
          accord = { accord: false as const, raison: "instance-en-panne" };
        }
        if (!accord.accord) {
          r.refuses.push({ id: l.id, raison: accord.raison });
          continue;
        }
        if (mode === "a-vide") {
          r.effaces.push(l.id);
          continue;
        }
        const ferme = await env.ANNUAIRE.prepare(
          `UPDATE titulaires SET etat = 'efface', efface_le = ? WHERE id = ? AND sans_le = ? AND vu_le IS ? AND veille_le = ? AND avis_effacement_le = ? AND ${CANDIDAT}`,
        )
          .bind(maintenant, l.id, l.sans_le, l.vu_le, l.veille_le, l.avis_effacement_le)
          .run();
        if (!ferme.meta.changes) {
          r.bouges.push(l.id);
          continue;
        }
        console.log(JSON.stringify({ porte: "effacement-douze-mois", titulaire: l.id }));
        const fait = await finir(env, l.id, l.zone, r);
        if (fait === "panne-stripe") return r;
        echecsDeSuite = fait === "fini" ? 0 : echecsDeSuite + 1;
        if (echecsDeSuite >= ECHECS_MAX) return r;
      }
      if (results.length < PAGE) break;
    }
  }
  return r;
}

/**
 * Finir l'effacement d'une ligne déjà fermée (`etat = 'efface'`) : Stripe, l'instance, puis l'annuaire. Rejouable : chaque étape
 * tient un second passage (un client déjà effacé chez Stripe est absent, une instance vide le reste).
 */
async function finir(env: Env, id: string, zone: string, r: Rapport): Promise<"fini" | "echec" | "panne-stripe"> {
  try {
    await paiement.arreterPourEffacement(env, id, "efface");
  } catch (e) {
    r.echecs.push(id);
    if (e instanceof PanneStripe) {
      r.panneStripe = true;
      return "panne-stripe";
    }
    return "echec";
  }
  try {
    await (await instanceDe(env, id, zone)).effacer();
    await env.ANNUAIRE.batch([
      env.ANNUAIRE.prepare(
        "UPDATE titulaires SET empreinte_courriel = 'efface:' || id, stripe_client = NULL, abonnement = NULL WHERE id = ? AND etat = 'efface'",
      ).bind(id),
      ...parrainage.aEffacer(env, id),
    ]);
  } catch {
    r.echecs.push(id);
    return "echec";
  }
  r.effaces.push(id);
  return "fini";
}

/** Le passage du cron : une ligne de journal, des nombres seulement. */
export async function passageDuJour(env: Env, maintenant = Date.now()): Promise<void> {
  const mode = modeEffacement(env);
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
      aFinir: r.aFinir.length,
      lotPlein: r.lotPlein,
      panneStripe: r.panneStripe,
    }),
  );
}
