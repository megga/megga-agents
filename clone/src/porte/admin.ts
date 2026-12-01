// La console de MEGGA côté Clones (lot C1.6, docs/clone-agent/10-console.md) : des nombres, jamais de contenu. Les
// routes /interne/admin/… ne répondent qu'avec la clé d'administration (CLE_ADMIN, différente du jeton de la console des
// titulaires) :
//  - GET /interne/admin/totaux : les titulaires par zone, pays et offre ; inscrits et actifs du jour et des 7 jours ;
//  - GET /interne/admin/titulaire?id=… : la fiche d'un titulaire, cherché par son identifiant opaque (son état et les
//    nombres de son relevé, jamais son portrait ni son journal) ;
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
