// Le contrôle d'une écriture avant sa proposition (ApplicationCle.controles ; l'agence, controler_annonce) : ce que sa réponse
// veut dire. Un refus revient au modèle comme une donnée, et rien n'est proposé ; ce que le titulaire doit vérifier, ou le
// silence du contrôle, se garde chiffré avec la proposition (a_valider.controle_c), et la file « À valider » le rend.

import { valeurJson } from "../../relais/src/borne";
import type { Magasin } from "./magasin";
import { texteNettoye } from "./tiers";

/** Un écart relevé par le contrôle : son motif, le champ, l'extrait du texte, et le mot en cause. */
export type Ecart = { motif: string; champ: string; extrait: string; mot?: string };
/**
 * Ce qui accompagne une proposition : à vérifier, avec le nombre des écarts qui n'ont pas tenu ; `relectureAFaire`, la relecture
 * du texte par un second modèle, que le service demande et que personne n'a faite ; ou `fait: false`, pas de réponse.
 */
export type Controle = { fait: true; aVerifier: Ecart[]; autres?: number; relectureAFaire?: true } | { fait: false };

/** Les écarts gardés au plus, et la longueur de chaque champ. */
const ECARTS_MAX = 40;
const COURT = 60;
const MOT = 100;
const EXTRAIT = 300;

const objet = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Les écarts d'une liste, nettoyés comme tout texte tiers et bornés ; un élément d'une autre forme est compté dans `autres`. */
function ecarts(v: unknown, langue: string): { lus: Ecart[]; autres: number } {
  const l = Array.isArray(v) ? v : [];
  const texte = (x: unknown, max: number) => (typeof x === "string" ? [...texteNettoye(x, langue).trim()].slice(0, max).join("") : "");
  const lus = l.slice(0, ECARTS_MAX).flatMap((x): Ecart[] => {
    const o = objet(x);
    const e = { motif: texte(o?.motif, COURT), champ: texte(o?.champ, COURT), extrait: texte(o?.extrait, EXTRAIT), mot: texte(o?.mot, MOT) };
    return e.motif ? [{ motif: e.motif, champ: e.champ, extrait: e.extrait, ...(e.mot ? { mot: e.mot } : {}) }] : [];
  });
  return { lus, autres: l.length - lus.length };
}

/**
 * La réponse du contrôle, telle que reçue. `refus` : ce que le modèle lira, rien n'est proposé. Sinon ce que la proposition
 * garde ; null, tout est bon, relecture comprise : seul un « false » du service la dit inutile. Une réponse illisible, coupée ou
 * d'une autre forme vaut un silence. De même « equipe_inconnue » : le service n'a pas de quoi contrôler, il n'a rien relevé.
 */
export function verdict(brut: string, langue: string): { refus: Record<string, unknown> } | { garde: Controle | null } {
  const r = objet(valeurJson(brut));
  if (!r || (r.trouve === false && r.motif === "equipe_inconnue")) return { garde: { fait: false } };
  const refus = ecarts(r.refus, langue);
  const court = (x: unknown, max: number) => (typeof x === "string" ? texteNettoye(x, langue).slice(0, max) : undefined);
  if (r.trouve === false || r.peut_partir === false || refus.lus.length || refus.autres) {
    const motif = court(r.motif, COURT);
    const detail = court(r.detail, EXTRAIT);
    return { refus: { ...(motif ? { motif } : {}), ...(detail ? { detail } : {}), ...(refus.lus.length ? { refus: refus.lus } : {}), ...(refus.autres ? { autres: refus.autres } : {}) } };
  }
  if (r.trouve !== true || r.peut_partir !== true) return { garde: { fait: false } };
  const a = ecarts(r.a_verifier, langue);
  const autres = a.autres + (typeof r.autres === "number" && Number.isSafeInteger(r.autres) && r.autres > 0 ? r.autres : 0);
  const relecture = r.relecture_a_faire !== false;
  return { garde: a.lus.length || autres || relecture ? { fait: true, aVerifier: a.lus, ...(autres ? { autres } : {}), ...(relecture ? { relectureAFaire: true } : {}) } : null };
}

const ETIQUETTE = "a_valider:controle";
export const chiffrerControle = (m: Magasin, c: Controle): Promise<string> => m.c(JSON.stringify(c), ETIQUETTE);
/** Le contrôle gardé avec une proposition ; illisible, il vaut un silence, jamais « tout est bon ». */
export async function controleGarde(m: Magasin, c: string): Promise<Controle> {
  try {
    return JSON.parse(await m.d(c, ETIQUETTE)) as Controle;
  } catch {
    return { fait: false };
  }
}
