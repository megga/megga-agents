// L'écart dû au sas (lot C3.6, docs/clone-agent/08, « C3 ») : ce que la pseudonymisation retire d'un brouillon. Sur de vrais
// fils (un mail reçu, puis la réponse du titulaire, comme le jeu), le clone écrit deux brouillons : l'un vers Claude, par le
// sas ; l'autre sur les modèles maison, sans sas (niveau strict). Chacun est comparé à la vraie réponse. Rien n'est gardé :
// ni les mails, ni les brouillons ; seulement des nombres (docs/clone-agent/17-essais-c3.md). Réservé aux essais.

import { accesGoogle } from "./comptes";
import { paire, propre, RECHERCHE } from "./jeu";
import type { Magasin } from "./magasin";
import { rediger } from "./premier";

/** Un pseudonyme du sas (« [PERSONNE_2] ») resté dans un brouillon : la ré-identification l'a manqué. */
const PSEUDONYME = /\[[A-Z]+(?:_\d+)?\]/g;

const mots = (t: string) => t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];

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
  const propres = new Set((recu.match(/(?<![.!?]\s)(?<!^)\b(?:\p{Lu}[\p{L}-]+|\p{N}+)\b/gmu) ?? []).map((x) => x.toLowerCase()));
  const r = new Set(mots(reponse));
  return [...propres].filter((x) => r.has(x.normalize("NFD").replace(/\p{M}/gu, "")));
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
  const acces = await accesGoogle(m).catch(() => null);
  if (!acces) return { raison: "compte" };
  const r = await m.env.RELAIS.lotGmail({ acces, recherche: RECHERCHE, nombre: 20, corps: false });
  const l = { avec: { d: [] as number[], k: [] as number[], p: 0, n: [] as number[] }, sans: { d: [] as number[], k: [] as number[], p: 0, n: [] as number[] } };
  let fils = 0;
  let attendus = 0;
  let echecs = 0;
  const vus = new Set<string>();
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
      if (d.length) t.k.push(d.filter((x) => m2.has(x.normalize("NFD").replace(/\p{M}/gu, ""))).length / d.length);
      t.p += texte.match(PSEUDONYME)?.length ?? 0;
      t.n.push(texte.length / Math.max(1, p.reponse.length));
    }
  }
  m.compter("ecart_mesures");
  const res = (t: typeof l.avec) => ({ distance: moyenne(t.d), details_repris: moyenne(t.k), pseudonymes_restes: t.p, longueur: moyenne(t.n) });
  return { fils, avec_sas: res(l.avec), sans_sas: res(l.sans), details_attendus: attendus, echecs };
}
