// Le parrainage des titulaires, côté porte (docs/parrainage.md). L'annuaire garde qui a parrainé qui, l'état et les dates,
// en identifiants opaques ; les crédits, les notifications et les courriels sont l'affaire de l'instance de chacun.
//
// Le rattachement se fait à la naissance du filleul ; la récompense, au premier abonnement payé du filleul (le webhook de
// Stripe). Chaque don est noté dans l'annuaire (verse_filleul, verse_parrain) et l'instance refuse une clé déjà vue : un
// événement relivré ne donne rien de plus, et une remise interrompue se reprend à la relivraison.

import { PARRAINAGE } from "../../commun/offres";
import type { Env } from "../env";
import { instanceDe } from "./instances";

/** Un alphabet sans confusion : ni I, L, O, 0 ni 1. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const FORME = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

/** 8 caractères tirés au hasard, sans biais : les octets au-delà du dernier multiple de 31 sont rejetés. */
function tirer(): string {
  let s = "";
  while (s.length < 8)
    for (const o of crypto.getRandomValues(new Uint8Array(16))) if (o < 248 && s.length < 8) s += ALPHABET[o % ALPHABET.length];
  return s;
}

/** Le code donné : undefined s'il n'y en a pas, null s'il est mal formé (il sera ignoré). */
export function lireCode(v: unknown): string | null | undefined {
  if (v === undefined || v === null || (typeof v === "string" && !v.trim())) return undefined;
  if (typeof v !== "string") return null;
  const c = v.trim().toUpperCase();
  return FORME.test(c) ? c : null;
}

const debutAnnee = (t = Date.now()) => Date.UTC(new Date(t).getUTCFullYear(), 0, 1);

/** Les parrainages récompensés de ce parrain depuis le 1er janvier. */
const recompensesDeLAnnee = async (env: Env, parrain: string): Promise<number> =>
  (await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM parrainages WHERE parrain = ? AND etat = 'recompense' AND paye_le >= ?").bind(parrain, debutAnnee()).first<{ n: number }>())?.n ?? 0;

/**
 * Le code actif du titulaire, créé à la première demande ; null s'il est suspendu par MEGGA. L'écriture ne se fait que si le
 * titulaire n'a ni code actif ni code suspendu : deux demandes simultanées ne font pas deux codes.
 */
async function codeActif(env: Env, titulaire: string): Promise<{ code: string | null; suspendu: boolean }> {
  const lire = () =>
    env.ANNUAIRE.prepare("SELECT code, actif, suspendu FROM parrainage_codes WHERE titulaire = ? AND (actif = 1 OR suspendu = 1) ORDER BY cree_le DESC, rowid DESC LIMIT 1")
      .bind(titulaire)
      .first<{ code: string; actif: number; suspendu: number }>();
  for (let essai = 0; essai < 3; essai++) {
    const c = await lire();
    if (c) return c.suspendu ? { code: null, suspendu: true } : { code: c.code, suspendu: false };
    // Un code déjà pris (une chance sur des centaines de milliards) : un autre tirage.
    await env.ANNUAIRE.prepare(
      "INSERT OR IGNORE INTO parrainage_codes (code, titulaire, cree_le) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM parrainage_codes WHERE titulaire = ?2 AND (actif = 1 OR suspendu = 1))",
    )
      .bind(tirer(), titulaire, Date.now())
      .run();
  }
  throw new Error("code de parrainage indisponible");
}

/**
 * Rattacher un filleul qui vient de naître au titulaire du code. Rend undefined sans code, sinon « rattache » ou « ignore ».
 * Ne fait jamais échouer la naissance : un code inconnu, désactivé, suspendu, celui du filleul lui-même, ou une panne, est
 * ignoré. Une naissance rejouée (deja) ne rattache pas : elle dit seulement si le filleul a déjà un parrain.
 */
export async function rattacher(env: Env, filleul: string, brut: unknown, deja = false): Promise<"rattache" | "ignore" | undefined> {
  const code = lireCode(brut);
  if (code === undefined) return undefined;
  try {
    if (deja) return (await env.ANNUAIRE.prepare("SELECT 1 FROM parrainages WHERE filleul = ?").bind(filleul).first()) ? "rattache" : "ignore";
    if (!code) return "ignore";
    const p = await env.ANNUAIRE.prepare(
      "SELECT c.titulaire, t.zone FROM parrainage_codes c JOIN titulaires t ON t.id = c.titulaire AND t.etat = 'actif' WHERE c.code = ? AND c.actif = 1 AND c.suspendu = 0",
    )
      .bind(code)
      .first<{ titulaire: string; zone: string }>();
    if (!p || p.titulaire === filleul) return "ignore";
    // Un filleul, un parrain, pour toujours.
    const ecrit = await env.ANNUAIRE.prepare("INSERT OR IGNORE INTO parrainages (filleul, parrain, code, cree_le) VALUES (?, ?, ?, ?)")
      .bind(filleul, p.titulaire, code, Date.now())
      .run();
    if (!ecrit.meta.changes) return "ignore";
    // Le parrain est prévenu (notification et courriel) ; une instance injoignable ne change rien au rattachement.
    // Le compte de l'année ne sert qu'au texte : illisible, l'annonce part comme sous le plafond.
    try {
      const n = await recompensesDeLAnnee(env, p.titulaire).catch(() => 0);
      await (await instanceDe(env, p.titulaire, p.zone)).annoncerFilleul(filleul, n >= PARRAINAGE.plafondAn);
    } catch {
      console.log(JSON.stringify({ porte: "parrainage-annonce-en-panne" }));
    }
    return "rattache";
  } catch {
    console.log(JSON.stringify({ porte: "parrainage-rattachement-en-panne" }));
    return "ignore";
  }
}

/** Ce que voit le titulaire : son code, son lien, ce que chacun gagne, et des nombres, jamais qui. */
export async function etat(env: Env, titulaire: string) {
  const { code, suspendu } = await codeActif(env, titulaire);
  const n = await env.ANNUAIRE.prepare(
    // inscrits : tous ceux qui se sont rattachés à son code, quel que soit leur état (comme l'atelier) ; un filleul
    // récompensé reste compté, le nombre ne redescend jamais au paiement.
    `SELECT COUNT(*) AS inscrits,
       SUM(CASE WHEN etat = 'recompense' THEN 1 ELSE 0 END) AS recompenses,
       SUM(CASE WHEN etat = 'recompense' AND paye_le >= ?2 THEN 1 ELSE 0 END) AS annee
     FROM parrainages WHERE parrain = ?1`,
  )
    .bind(titulaire, debutAnnee())
    .first<{ inscrits: number | null; recompenses: number | null; annee: number | null }>();
  const annee = n?.annee ?? 0;
  return {
    code,
    lien_chemin: code ? `/clone/inscription?parrain=${code}` : null,
    credits: { parrain: PARRAINAGE.creditsParrain, filleul: PARRAINAGE.creditsFilleul },
    plafond: PARRAINAGE.plafondAn,
    annee: { recompenses: annee, restants: Math.max(0, PARRAINAGE.plafondAn - annee) },
    inscrits: n?.inscrits ?? 0,
    recompenses: n?.recompenses ?? 0,
    suspendu,
  };
}

/** Un nouveau code : l'ancien cesse de valoir, les filleuls déjà rattachés restent. Null si MEGGA a suspendu le code. */
export async function changerCode(env: Env, titulaire: string): Promise<string | null> {
  for (let essai = 0; essai < 3; essai++) {
    const code = tirer();
    // Une suspension arrivée entre-temps l'emporte : rien n'est écrit.
    const [, ecrit] = await env.ANNUAIRE.batch([
      env.ANNUAIRE.prepare("UPDATE parrainage_codes SET actif = 0 WHERE titulaire = ?1 AND NOT EXISTS (SELECT 1 FROM parrainage_codes WHERE titulaire = ?1 AND suspendu = 1)").bind(titulaire),
      env.ANNUAIRE.prepare(
        "INSERT OR IGNORE INTO parrainage_codes (code, titulaire, cree_le) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM parrainage_codes WHERE titulaire = ?2 AND suspendu = 1)",
      ).bind(code, titulaire, Date.now()),
    ]);
    if (ecrit.meta.changes) return code;
    if (await env.ANNUAIRE.prepare("SELECT 1 FROM parrainage_codes WHERE titulaire = ? AND suspendu = 1").bind(titulaire).first()) return null;
  }
  throw new Error("code de parrainage indisponible");
}

/** Un paiement réel : ni un essai gratuit (rien à payer), ni une facture à zéro. */
export function paiementReel(o: { payment_status?: string; amount_paid?: number; amount_total?: number }): boolean {
  if (o.payment_status === "no_payment_required") return false;
  return ![o.amount_paid, o.amount_total].some((m) => typeof m === "number" && m <= 0);
}

type Ligne = {
  parrain: string | null;
  etat: string;
  verse_filleul: number;
  verse_parrain: number;
  client_filleul: string | null;
  zone_filleul: string;
  client_parrain: string | null;
  zone_parrain: string | null;
};

/**
 * Le premier abonnement payé d'un filleul : le parrainage passe de « inscrit » à « recompense » (ou « plafond », ou
 * « refuse » si le parrain paie avec le même client Stripe), puis chacun reçoit ses crédits. Appelé à chaque paiement d'une
 * offre : un parrainage déjà réglé dont un don manque (une instance injoignable la fois d'avant) le reprend. Un don en
 * échec lève : le webhook répond 5xx et Stripe relivre.
 */
export async function recompenser(env: Env, filleul: string): Promise<void> {
  const a = env.ANNUAIRE;
  const lire = () =>
    a
      .prepare(
        `SELECT p.parrain, p.etat, p.verse_filleul, p.verse_parrain, f.stripe_client AS client_filleul, f.zone AS zone_filleul,
           r.stripe_client AS client_parrain, r.zone AS zone_parrain
         FROM parrainages p JOIN titulaires f ON f.id = p.filleul AND f.etat = 'actif'
           LEFT JOIN titulaires r ON r.id = p.parrain AND r.etat = 'actif'
         WHERE p.filleul = ?`,
      )
      .bind(filleul)
      .first<Ligne>();
  let p = await lire();
  if (!p) return;
  if (p.etat === "inscrit") {
    // Chaque écriture ne vaut que depuis « inscrit » : deux livraisons simultanées ne règlent le parrainage qu'une fois.
    if (p.client_parrain && p.client_filleul === p.client_parrain)
      await a.prepare("UPDATE parrainages SET etat = 'refuse', motif = 'meme_client' WHERE filleul = ? AND etat = 'inscrit'").bind(filleul).run();
    else
      await a
        .prepare(
          `UPDATE parrainages SET paye_le = ?2, etat = CASE
             WHEN parrain IS NULL OR (SELECT COUNT(*) FROM parrainages AS x WHERE x.parrain = parrainages.parrain AND x.etat = 'recompense' AND x.paye_le >= ?3) < ?4
             THEN 'recompense' ELSE 'plafond' END
           WHERE filleul = ?1 AND etat = 'inscrit'`,
        )
        .bind(filleul, Date.now(), debutAnnee(), PARRAINAGE.plafondAn)
        .run();
    p = await lire();
    if (!p) return;
  }
  if (p.etat !== "recompense" && p.etat !== "plafond") return;
  if (!p.verse_filleul) {
    await (await instanceDe(env, filleul, p.zone_filleul)).offrirCredits(`parrainage:${filleul}:filleul`, PARRAINAGE.creditsFilleul, "filleul");
    await a.prepare("UPDATE parrainages SET verse_filleul = 1 WHERE filleul = ?").bind(filleul).run();
  }
  if (p.parrain && p.zone_parrain && !p.verse_parrain) {
    const parrain = await instanceDe(env, p.parrain, p.zone_parrain);
    const cle = `parrainage:${filleul}:parrain`;
    if (p.etat === "recompense") {
      const n = await recompensesDeLAnnee(env, p.parrain);
      await parrain.offrirCredits(cle, PARRAINAGE.creditsParrain, "parrain", { restants: Math.max(0, PARRAINAGE.plafondAn - n) });
    } else await parrain.offrirCredits(cle, 0, "plafond");
    await a.prepare("UPDATE parrainages SET verse_parrain = 1 WHERE filleul = ?").bind(filleul).run();
  }
}

const iso = (t: number | null) => (t ? new Date(t).toISOString() : null);

/** Pour MEGGA : les totaux et les 200 derniers parrainages, en identifiants opaques. */
export async function releveAdmin(env: Env) {
  const a = env.ANNUAIRE;
  const [totaux, liste] = await a.batch([
    a
      .prepare(
        `SELECT (SELECT COUNT(*) FROM parrainage_codes WHERE actif = 1) AS codes,
           SUM(CASE WHEN etat = 'inscrit' THEN 1 ELSE 0 END) AS inscrits,
           SUM(CASE WHEN etat = 'recompense' THEN 1 ELSE 0 END) AS recompenses,
           SUM(CASE WHEN etat = 'plafond' THEN 1 ELSE 0 END) AS plafond,
           SUM(CASE WHEN etat = 'refuse' THEN 1 ELSE 0 END) AS refuses,
           SUM(verse_filleul) * ?1 + SUM(CASE WHEN etat = 'recompense' THEN verse_parrain ELSE 0 END) * ?2 AS credits_donnes
         FROM parrainages`,
      )
      .bind(PARRAINAGE.creditsFilleul, PARRAINAGE.creditsParrain),
    a.prepare("SELECT filleul, parrain, etat, motif, cree_le, paye_le FROM parrainages ORDER BY cree_le DESC, rowid DESC LIMIT 200"),
  ]);
  const t = (totaux.results[0] ?? {}) as Record<string, number | null>;
  return {
    totaux: {
      codes: t.codes ?? 0,
      inscrits: t.inscrits ?? 0,
      recompenses: t.recompenses ?? 0,
      plafond: t.plafond ?? 0,
      refuses: t.refuses ?? 0,
      credits_donnes: t.credits_donnes ?? 0,
    },
    parrainages: (liste.results as { filleul: string; parrain: string | null; etat: string; motif: string | null; cree_le: number; paye_le: number | null }[]).map((x) => ({
      filleul: x.filleul,
      parrain: x.parrain,
      etat: x.etat,
      motif: x.motif,
      cree_le: iso(x.cree_le),
      paye_le: iso(x.paye_le),
    })),
  };
}

/**
 * Suspendre (vrai) ou rétablir le code d'un titulaire. Suspendu, aucun de ses codes ne vaut et il ne peut pas en créer : un
 * titulaire sans code en reçoit un, suspendu, pour que la suspension tienne. Rétabli, son code le plus récent revaut.
 * Faux si le titulaire n'existe pas.
 */
export async function suspendre(env: Env, titulaire: string, suspendu: boolean): Promise<boolean> {
  const a = env.ANNUAIRE;
  if (!(await a.prepare("SELECT 1 FROM titulaires WHERE id = ? AND etat = 'actif'").bind(titulaire).first())) return false;
  if (suspendu)
    await a.batch([
      a
        .prepare("INSERT OR IGNORE INTO parrainage_codes (code, titulaire, actif, suspendu, cree_le) SELECT ?1, ?2, 0, 1, ?3 WHERE NOT EXISTS (SELECT 1 FROM parrainage_codes WHERE titulaire = ?2)")
        .bind(tirer(), titulaire, Date.now()),
      a.prepare("UPDATE parrainage_codes SET actif = 0, suspendu = 1 WHERE titulaire = ?").bind(titulaire),
    ]);
  else
    await a.batch([
      a.prepare("UPDATE parrainage_codes SET suspendu = 0 WHERE titulaire = ?").bind(titulaire),
      a.prepare("UPDATE parrainage_codes SET actif = 1 WHERE code = (SELECT code FROM parrainage_codes WHERE titulaire = ? ORDER BY cree_le DESC, rowid DESC LIMIT 1)").bind(titulaire),
    ]);
  return true;
}

/** Refuser un parrainage encore « inscrit » (geste de MEGGA) : personne ne sera crédité. */
export async function refuser(env: Env, filleul: string): Promise<"refuse" | "introuvable" | "deja_regle"> {
  const a = env.ANNUAIRE;
  const ecrit = await a.prepare("UPDATE parrainages SET etat = 'refuse', motif = 'megga' WHERE filleul = ? AND etat = 'inscrit'").bind(filleul).run();
  if (ecrit.meta.changes) return "refuse";
  return (await a.prepare("SELECT 1 FROM parrainages WHERE filleul = ?").bind(filleul).first()) ? "deja_regle" : "introuvable";
}

/**
 * L'effacement d'un titulaire, dans la même écriture que celui de sa ligne : son code disparaît, ses parrainages comme
 * filleul aussi ; ceux où il était parrain perdent son identifiant (gardés pour les totaux, sans lien vers personne).
 */
export function aEffacer(env: Env, titulaire: string): D1PreparedStatement[] {
  const a = env.ANNUAIRE;
  return [
    a.prepare("DELETE FROM parrainage_codes WHERE titulaire = ?").bind(titulaire),
    a.prepare("DELETE FROM parrainages WHERE filleul = ?").bind(titulaire),
    a.prepare("UPDATE parrainages SET parrain = NULL WHERE parrain = ?").bind(titulaire),
  ];
}
