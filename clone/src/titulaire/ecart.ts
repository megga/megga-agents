// L'écart dû au sas (lot C3.6, docs/clone-agent/08, « C3 ») : ce que la pseudonymisation retire d'un brouillon. Sur de vrais
// fils (un mail reçu, puis la réponse du titulaire, comme le jeu), le clone écrit deux brouillons : l'un vers Claude, par le
// sas ; l'autre sur les modèles maison, sans sas (niveau strict). Chacun est comparé à la vraie réponse. Rien n'est gardé :
// ni les mails, ni les brouillons, ni les tâches qui les ont écrits ; seulement des nombres (docs/clone-agent/17-essais-c3.md).
// La dépense des modèles, elle, est comptée au titulaire comme toute autre. Réservé aux essais.

import { enForme } from "../../commun/formes-unicode";
import * as boite from "./boite";
import { paire, propre, RECHERCHE } from "./jeu";
import type { Magasin } from "./magasin";
import { rediger } from "./premier";

/** Un pseudonyme du sas (« [PERSONNE_2] ») resté dans un brouillon : la ré-identification l'a manqué. */
const PSEUDONYME = /\[(?:TITULAIRE|PRENOM_TITULAIRE|[A-Z]{3,}_\d+)\]/g;

const mots = (t: string) => enForme(t.toLowerCase(), "NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];

/** La distance d'édition entre deux textes, en mots, rapportée à la longueur du plus long : 0 identiques, 1 tout diffère. */
export function distance(a: string, b: string): number {
  const x = mots(a);
  const y = mots(b);
  if (!x.length && !y.length) return 0;
  let prec = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cour = [i];
    for (let j = 1; j <= y.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prec = cour;
  }
  return prec[y.length] / Math.max(x.length, y.length);
}

/**
 * Les détails d'un fil : les noms propres et les nombres du mail reçu que la vraie réponse reprend (un prénom, une date, un
 * numéro de devis). Ce sont eux que le sas masque ; un bon brouillon les reprend aussi.
 */
export function details(recu: string, reponse: string): string[] {
  // Les mots à majuscule (hors début de phrase) et les nombres ; une ligne seule à majuscule (une signature) compte aussi.
  const propres = new Set(
    (recu.match(/(?<![.!?]\s)(?<![\p{L}\p{N}])(?:\p{Lu}[\p{L}-]+|\p{N}+)(?![\p{L}\p{N}])/gu) ?? []).map((x) => enForme(x.toLowerCase(), "NFD").replace(/\p{M}/gu, "")),
  );
  // Le premier mot du texte prend sa majuscule au début de la phrase : ce n'est pas un détail.
  const premier = recu.trim().match(/^\p{Lu}[\p{L}-]*/u)?.[0];
  if (premier) propres.delete(enForme(premier.toLowerCase(), "NFD").replace(/\p{M}/gu, ""));
  const r = new Set(mots(reponse));
  return [...propres].filter((x) => r.has(x));
}

const moyenne = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 100) / 100 : null);

export type Ecart = {
  fils: number;
  avec_sas: { distance: number | null; details_repris: number | null; pseudonymes_restes: number; longueur: number | null };
  sans_sas: { distance: number | null; details_repris: number | null; pseudonymes_restes: number; longueur: number | null };
  details_attendus: number;
  echecs: number;
};

/** L'écart mesuré sur `n` fils au plus. Seulement des nombres ; chaque texte est oublié aussitôt comparé. */
export async function mesurerEcart(m: Magasin, n = 10): Promise<Ecart | { raison: string }> {
  // Un titulaire en niveau strict n'envoie rien à Claude : il n'y a pas d'écart à mesurer.
  if (m.config().clone.niveau === "strict") return { raison: "strict" };
  const acces = await boite.ouvrir(m, "mail").catch(() => null);
  if (!acces) return { raison: "compte" };
  const r = await boite.lot(m, acces, RECHERCHE, { nombre: 20, corps: false });
  const l = { avec: { d: [] as number[], k: [] as number[], p: 0, n: [] as number[] }, sans: { d: [] as number[], k: [] as number[], p: 0, n: [] as number[] } };
  let fils = 0;
  let attendus = 0;
  let echecs = 0;
  const vus = new Set<string>();
  // Les tâches de la mesure (leur fil chiffré porte le mail et les brouillons) s'effacent à la fin, même en erreur.
  const avant = m.sql<{ n: number }>("SELECT COALESCE(MAX(rowid), 0) AS n FROM taches")[0].n;
  try {
  for (const x of r.mails) {
    if (fils >= n) break;
    if (vus.has(x.fil)) continue;
    vus.add(x.fil);
    const p = await paire(m, acces, x.fil, x.id);
    if (!p) continue;
    // La vraie réponse, déjà lue par l'ingestion, n'est jamais parmi les exemples du clone : il la recopierait.
    const exclure = new Set(m.sql<{ id: number }>("SELECT e.id FROM exemples e JOIN mails y ON y.id = e.ref WHERE y.externe = ?", x.id).map((y) => y.id));
    const avec = await rediger(m, p.recu, 0, exclure, "standard");
    const sans = await rediger(m, p.recu, 0, exclure, "strict");
    if (!avec || !sans) {
      echecs++;
      continue;
    }
    fils++;
    const d = details(p.recu.corps, p.reponse);
    attendus += d.length;
    for (const [cle, texte] of [["avec", propre(avec)], ["sans", propre(sans)]] as const) {
      const t = l[cle];
      t.d.push(distance(texte, p.reponse));
      const m2 = new Set(mots(texte));
      if (d.length) t.k.push(d.filter((x) => m2.has(x)).length / d.length);
      t.p += texte.match(PSEUDONYME)?.length ?? 0;
      t.n.push(texte.length / Math.max(1, p.reponse.length));
    }
  }
  } finally {
    m.sql("DELETE FROM taches WHERE rowid > ?", avant);
  }
  m.compter("ecart_mesures");
  const res = (t: typeof l.avec) => ({ distance: moyenne(t.d), details_repris: moyenne(t.k), pseudonymes_restes: t.p, longueur: moyenne(t.n) });
  return { fils, avec_sas: res(l.avec), sans_sas: res(l.sans), details_attendus: attendus, echecs };
}
