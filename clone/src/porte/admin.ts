// La console de MEGGA côté Clones (lot C1.6, docs/clone-agent/10-console.md) : des nombres, jamais de contenu. Les
// routes /interne/admin/… ne répondent qu'avec la clé d'administration (CLE_ADMIN, différente du jeton de la console des
// titulaires) :
//  - GET /interne/admin/totaux : les titulaires par zone, pays et offre ; inscrits et actifs du jour et des 7 jours ;
//  - GET /interne/admin/titulaire?id=… : la fiche d'un titulaire, cherché par son identifiant opaque (son état et les
//    nombres de son relevé, jamais son portrait ni son journal) ;
//  - POST /interne/admin/titulaires { page, etats, offres, depuis, jusqua, ids } : la grille de la console (décision de
//    Julien du 06.12.2026), 9 titulaires par page et leur total ; sans e-mail, que l'annuaire n'a pas (grille, plus bas) ;
//  - POST /interne/admin/couper et /interne/admin/relancer { titulaire } : couper un clone (mis en pause, le titulaire ne
//    peut pas le relancer, il est prévenu) ou le relancer. La console décide qui peut le faire (une personne pour couper,
//    deux pour relancer) et note le geste à son journal ;
//  - l'argent des clones (lot 3 de l'audit, 3.6, src/porte/argent.ts) : GET /interne/admin/grille et
//    /interne/admin/argent?id=…, POST /interne/admin/rembourser, /interne/admin/credits et /interne/admin/portail ;
//  - POST /interne/admin/reenvelopper { apres } : pendant une rotation de la clé de zone, réenvelopper la clé de 100
//    titulaires (coupés compris), à partir d'un identifiant ; rend le suivant, null à la fin.

import type { Env } from "../env";
import { instanceDe } from "./instances";

const JOUR = 86_400_000;
export const debutDuJour = (t = Date.now()) => t - (t % JOUR);

type Compte = { cle: string; n: number };
/**
 * Au-dessous de 5 titulaires, un pays ou une zone se fond dans « autres », et « autres » lui-même ne s'affiche qu'à partir
 * de 5 : un petit compte désignerait quelqu'un. Les offres ne désignent personne : leurs comptes sont exacts.
 */
const SEUIL = 5;
function parCle(l: Compte[], seuil = SEUIL): Record<string, number> {
  const r: Record<string, number> = {};
  let autres = 0;
  for (const x of l) {
    if (x.n < seuil) autres += x.n;
    else r[x.cle] = x.n;
  }
  if (autres > 0 && autres >= seuil) r.autres = autres;
  return r;
}

export async function totaux(env: Env): Promise<Record<string, unknown>> {
  const jour = debutDuJour();
  const semaine = jour - 6 * JOUR;
  const a = env.ANNUAIRE;
  const [zones, pays, offres, chiffres] = await a.batch([
    a.prepare("SELECT zone AS cle, COUNT(*) AS n FROM titulaires WHERE etat = 'actif' GROUP BY zone"),
    a.prepare("SELECT pays AS cle, COUNT(*) AS n FROM titulaires WHERE etat = 'actif' GROUP BY pays"),
    a.prepare("SELECT offre AS cle, COUNT(*) AS n FROM titulaires WHERE etat = 'actif' GROUP BY offre"),
    a
      .prepare(
        `SELECT COUNT(*) AS titulaires,
           SUM(CASE WHEN vu_le >= ?1 THEN 1 ELSE 0 END) AS actifs_jour,
           SUM(CASE WHEN vu_le >= ?2 THEN 1 ELSE 0 END) AS actifs_7j,
           SUM(CASE WHEN cree_le >= ?1 THEN 1 ELSE 0 END) AS inscrits_jour,
           SUM(CASE WHEN cree_le >= ?2 THEN 1 ELSE 0 END) AS inscrits_7j,
           SUM(coupe) AS coupes,
           SUM(CASE WHEN offre = 'free' AND cree_le >= ?3 THEN 1 ELSE 0 END) AS gratuits_mois
         FROM titulaires WHERE etat = 'actif'`,
      )
      .bind(jour, semaine, Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)),
  ]);
  const c = (chiffres.results[0] ?? {}) as Record<string, number | null>;
  return {
    titulaires: c.titulaires ?? 0,
    actifs_jour: c.actifs_jour ?? 0,
    actifs_7j: c.actifs_7j ?? 0,
    inscrits_jour: c.inscrits_jour ?? 0,
    inscrits_7j: c.inscrits_7j ?? 0,
    coupes: c.coupes ?? 0,
    // Les places gratuites du mois encore libres (la valve de naissance, index.ts).
    places_gratuites: Math.max(0, Number(env.PLACES_GRATUITES) - Number(c.gratuits_mois ?? 0)),
    par_zone: parCle(zones.results as Compte[]),
    par_pays: parCle(pays.results as Compte[]),
    par_offre: parCle(offres.results as Compte[], 0),
  };
}

type Fiche = { id: string; zone: string; pays: string; offre: string; cree_le: number; vu_le: number | null; coupe: number };

const ficheDe = (env: Env, id: string) =>
  env.ANNUAIRE.prepare("SELECT id, zone, pays, offre, cree_le, vu_le, coupe FROM titulaires WHERE id = ? AND etat = 'actif'").bind(id).first<Fiche>();

/** La fiche d'un titulaire : son état et son relevé (des nombres), ou null. */
export async function fiche(env: Env, id: string): Promise<Record<string, unknown> | null> {
  const f = await ficheDe(env, id);
  if (!f) return null;
  const iso = (t: number | null) => (t ? new Date(t).toISOString() : null);
  return {
    titulaire: f.id,
    zone: f.zone,
    pays: f.pays,
    offre: f.offre,
    inscrit_le: iso(f.cree_le),
    vu_le: iso(f.vu_le)?.slice(0, 10) ?? null,
    // L'instance fait foi (l'annuaire peut avoir manqué une écriture) ; l'annuaire sert aux totaux.
    ...(await (async () => {
      const releve = await (await instanceDe(env, f.id, f.zone)).releve();
      return { coupe: releve.coupe === undefined ? f.coupe === 1 : releve.coupe === 1, releve };
    })()),
  };
}

/** Couper (vrai) ou relancer (faux) un clone : l'annuaire, puis l'instance, qui se met en pause et prévient le titulaire. */
export async function couper(env: Env, id: string, coupe: boolean): Promise<boolean> {
  const f = await ficheDe(env, id);
  if (!f) return false;
  await (await instanceDe(env, f.id, f.zone)).couperParMegga(coupe);
  await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = ? WHERE id = ?").bind(coupe ? 1 : 0, f.id).run();
  return true;
}

/**
 * La grille de la console de MEGGA (décision de Julien du 06.12.2026, docs/clone-agent/10-console.md, qui remplace la règle
 * C1.6 « jamais une liste ») : une page de 9 titulaires, du plus récent au plus ancien. L'annuaire n'a ni nom ni e-mail :
 * la console lit les adresses chez elle, et c'est elle qui cherche un morceau d'e-mail ; elle envoie ici les identifiants
 * opaques trouvés (ids). Chaque ligne : l'identifiant, le pays, l'offre, l'inscription, la dernière visite, son état.
 * Coupé se lit dans l'annuaire (la fiche, elle, le relit dans l'instance) : une page ne réveille aucune instance.
 */
export const PAR_PAGE = 9;
/**
 * Actif : venu dans les 7 derniers jours (comme actifs_7j des totaux) ; inactif : pas venu depuis, ou jamais ; coupé : coupé
 * par MEGGA, quelle que soit sa dernière visite. Les trois ne se recouvrent pas.
 */
export const JOURS_ACTIF = 7;
/** Au plus 1 000 identifiants par page demandée : la console refuse avant un morceau d'e-mail trop large. */
export const IDS_MAX = 1000;
const ETATS = ["actif", "inactif", "coupe"] as const;
type EtatTitulaire = (typeof ETATS)[number];

/** Une demande de grille mal formée : 400. */
export class RefusPage extends Error {}

function liste<T extends string>(v: unknown, nom: string, valable: (x: string) => boolean, max: number): T[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === "string" && valable(x))) throw new RefusPage(`${nom} invalide`);
  return [...new Set(v as T[])];
}

function instantOuNul(v: unknown, nom: string): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) throw new RefusPage(`${nom} : un instant en millisecondes`);
  return v;
}

export type LigneTitulaire = { titulaire: string; pays: string; offre: string; inscrit_le: string; vu_le: string | null; etat: EtatTitulaire };
export type PageTitulaires = { total: number; page: number; par_page: number; lignes: LigneTitulaire[] };

/**
 * c : { page (dès 1), etats (actif, inactif, coupe), offres, depuis et jusqua (l'inscription, en millisecondes, bornes
 * comprises), ids (au plus 1 000 identifiants opaques ; absent : tous) }. Un filtre vide ne filtre rien ; plusieurs valeurs
 * d'un même filtre s'additionnent (ou), les filtres se croisent (et).
 */
export async function pageTitulaires(env: Env, c: Record<string, unknown>, maintenant = Date.now()): Promise<PageTitulaires> {
  const page = c.page ?? 1;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > 1_000_000) throw new RefusPage("page : un entier dès 1");
  const etats = liste<EtatTitulaire>(c.etats, "etats", (x) => (ETATS as readonly string[]).includes(x), ETATS.length);
  const offres = liste<string>(c.offres, "offres", (x) => /^[a-z]{1,12}$/.test(x), 10);
  const ids = c.ids === undefined ? null : liste<string>(c.ids, "ids", (x) => /^t_[A-Za-z0-9_-]{4,60}$/.test(x), IDS_MAX);
  const depuis = instantOuNul(c.depuis, "depuis");
  const jusqua = instantOuNul(c.jusqua, "jusqua");
  const vide: PageTitulaires = { total: 0, page, par_page: PAR_PAGE, lignes: [] };
  if (ids && !ids.length) return vide;

  const conditions = ["t.etat = 'actif'"];
  const params: (string | number)[] = ids ? [JSON.stringify(ids)] : [];
  // Le seuil de l'activité part du début du jour, comme les totaux (vu_le n'est écrit qu'une fois par jour).
  const seuil = debutDuJour(maintenant) - (JOURS_ACTIF - 1) * JOUR;
  const parEtat: Record<EtatTitulaire, string> = {
    actif: "(t.coupe = 0 AND t.vu_le >= ?)",
    inactif: "(t.coupe = 0 AND (t.vu_le IS NULL OR t.vu_le < ?))",
    coupe: "t.coupe = 1",
  };
  if (etats.length && etats.length < ETATS.length) {
    conditions.push(`(${etats.map((e) => parEtat[e]).join(" OR ")})`);
    for (const e of etats) if (e !== "coupe") params.push(seuil);
  }
  if (offres.length) {
    conditions.push("t.offre IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(offres));
  }
  if (depuis !== null) {
    conditions.push("t.cree_le >= ?");
    params.push(depuis);
  }
  if (jusqua !== null) {
    conditions.push("t.cree_le <= ?");
    params.push(jusqua);
  }
  // Avec des identifiants : chacun lu par la clé primaire (au plus 1 000), puis trié. Sans : l'index (etat, cree_le, id)
  // donne l'ordre, et la page ne lit pas au-delà d'elle-même (plus les pages qui la précèdent).
  const depart = ids ? "json_each(?) AS j CROSS JOIN titulaires AS t ON t.id = j.value" : "titulaires AS t";
  const ou = conditions.join(" AND ");
  const a = env.ANNUAIRE;
  const [compte, lignes] = await a.batch([
    a.prepare(`SELECT COUNT(*) AS n FROM ${depart} WHERE ${ou}`).bind(...params),
    a
      .prepare(`SELECT t.id, t.pays, t.offre, t.cree_le, t.vu_le, t.coupe FROM ${depart} WHERE ${ou} ORDER BY t.cree_le DESC, t.id DESC LIMIT ? OFFSET ?`)
      .bind(...params, PAR_PAGE, (page - 1) * PAR_PAGE),
  ]);
  type Brut = { id: string; pays: string; offre: string; cree_le: number; vu_le: number | null; coupe: number };
  return {
    total: Number((compte.results[0] as { n?: number } | undefined)?.n ?? 0),
    page,
    par_page: PAR_PAGE,
    lignes: (lignes.results as Brut[]).map((l) => ({
      titulaire: l.id,
      pays: l.pays,
      offre: l.offre,
      inscrit_le: new Date(l.cree_le).toISOString(),
      vu_le: l.vu_le ? new Date(l.vu_le).toISOString().slice(0, 10) : null,
      etat: l.coupe === 1 ? "coupe" : l.vu_le !== null && l.vu_le >= seuil ? "actif" : "inactif",
    })),
  };
}

/** Une page de la rotation de la clé de zone : 100 titulaires, par identifiant croissant. Des nombres seulement. */
export async function reenvelopper(env: Env, apres: string): Promise<{ faits: number; versions: Record<string, number>; suivant: string | null }> {
  const l = await env.ANNUAIRE.prepare("SELECT id, zone FROM titulaires WHERE etat = 'actif' AND id > ? ORDER BY id LIMIT 100").bind(apres).all<{ id: string; zone: string }>();
  const versions: Record<string, number> = {};
  for (const t of l.results) {
    // Une instance dont la clé de zone manque (retirée trop tôt) est comptée à part ; la page continue.
    const v = await (await instanceDe(env, t.id, t.zone)).cleCourante().catch(() => "illisible");
    versions[v] = (versions[v] ?? 0) + 1;
  }
  return { faits: l.results.length, versions, suivant: l.results.length === 100 ? l.results[99].id : null };
}
