// Le classement des données (docs/clone-agent/12-confidentialite.md, « Les trois classes »).
//
// A : sensible (santé, comptes, identité officielle, juridique, secrets) : jamais à l'extérieur, même pseudonymisée.
// B : personnelle : à l'extérieur seulement pseudonymisée.
// C : neutre.
//
// Prototype : des règles (formats et vocabulaire). En production, un détecteur d'entités ouvert s'y ajoute, servi
// par les modèles maison. Dans le doute, la classe la plus haute.

import type { Classe } from "../../commun/modele";

/** Ce qui fait passer un texte en classe A, avec le nom de la raison (sans la valeur, pour le journal). */
interface Detecteur {
  raison: string;
  trouve(texte: string): boolean;
}

const sansEspaces = (s: string) => s.replace(/[\s.-]/g, "");

/**
 * Les suites de groupes d'un passage trouvé, de toutes les longueurs. Un motif glouton avale le mot qui suit (« … 7034
 * merci » : « merc » passe pour un groupe d'IBAN) ou un code (« 4111 … 1111 123 », 19 chiffres faux) ; chaque suite est
 * essayée, pour que le vrai numéro ne passe jamais pour du texte (relecture de l'audit, 25.11.2026).
 */
export function suites(brut: string): string[] {
  const g = brut.split(/[\s.-]+/).filter(Boolean);
  const l: string[] = [];
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j <= g.length; j++) l.push(g.slice(i, j).join(""));
  return l;
}

/** Une suite de groupes qui a la forme d'une carte : un bloc de 13 à 19 chiffres, des groupes de quatre (le dernier de un à quatre), ou 4-6-5. */
const formeCarte = (s: string[]) =>
  (s.length === 1 && /^\d{13,19}$/.test(s[0])) ||
  (s.length >= 4 && s.slice(0, -1).every((x) => x.length === 4) && s[s.length - 1].length <= 4) ||
  (s.length === 3 && s[0].length === 4 && s[1].length === 6 && s[2].length === 5);

/**
 * Pour les cartes : le passage entier, comme avant, et seulement les suites qui ont la forme d'une carte. Toutes les suites
 * d'un numéro de commande, de deux téléphones ou de dates feraient passer une sur dix pour une carte (la clé de Luhn).
 */
export function suitesCarte(brut: string): string[] {
  const g = brut.split(/[\s.-]+/).filter(Boolean);
  const l = [g.join("")];
  for (let i = 0; i < g.length; i++) for (let j = i + 1; j <= g.length; j++) if (formeCarte(g.slice(i, j))) l.push(g.slice(i, j).join(""));
  return l;
}

/** IBAN : forme et clé de contrôle (mod 97). */
function ibanValide(brut: string): boolean {
  const s = sansEspaces(brut).toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const tourne = s.slice(4) + s.slice(0, 4);
  let reste = 0;
  for (const c of tourne) {
    const v = /\d/.test(c) ? c : String(c.charCodeAt(0) - 55);
    for (const ch of v) reste = (reste * 10 + Number(ch)) % 97;
  }
  return reste === 1;
}

/** Numéro de carte : 13 à 19 chiffres et clé de Luhn. */
function luhn(brut: string): boolean {
  const s = sansEspaces(brut);
  if (!/^\d{13,19}$/.test(s)) return false;
  let somme = 0;
  for (let i = 0; i < s.length; i++) {
    let d = Number(s[s.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    somme += d;
  }
  return somme % 10 === 0;
}

const MOTS_A = [
  // Santé
  /\b(diagnosti\w*|ordonnance|maladie|m[ée]dica\w*|th[ée]rapie|chimioth[ée]rapie|cancer|d[ée]pression|grossesse|enceinte|hospitalis\w*|s[ée]ropositi\w*|vih|psychiatr\w*|handicap)\b/i,
  /\b(diagnosed|prescription|medication|therapy|chemotherapy|depression|pregnan\w*|hospitali[sz]\w*|hiv|psychiatr\w*|disabilit\w*|illness|disease)\b/i,
  /\b(krankheit|schwanger\w*|therapie|enfermedad|embarazada|terapia|malattia|incinta)\b/i,
  // Juridique
  /\b(avocat|proc[èe]s|plainte|tribunal|litige|mise en demeure|garde à vue|condamn\w*)\b/i,
  /\b(lawyer|attorney|lawsuit|sued|court case|indicted|convicted|anwalt|klage|vor gericht|abogado|demanda judicial|avvocato|processo penale|denuncia)\b/i,
  // Opinions, religion, orientation
  /\b(religion|religieu\w*|syndiqu\w*|orientation sexuelle|homosexu\w*|parti politique)\b/i,
  // Secrets
  /\b(mot de passe|mots de passe|mdp|password|code secret|code pin|code d'acc[èe]s)\b/i,
];

const DETECTEURS: Detecteur[] = [
  {
    raison: "iban",
    // En majuscules ou non, groupé par des espaces, des points ou des tirets.
    trouve: (t) => [...t.matchAll(/\b[A-Z]{2}\d{2}(?:[ .-]?[A-Z0-9]{4}){2,7}(?:[ .-]?[A-Z0-9]{1,4})?\b/gi)].some((m) => suites(m[0]).some(ibanValide)),
  },
  { raison: "carte", trouve: (t) => [...t.matchAll(/\b(?:\d[ .-]?){13,19}\b/g)].some((m) => suitesCarte(m[0]).some(luhn)) },
  { raison: "avs", trouve: (t) => /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/.test(t) },
  { raison: "secu-fr", trouve: (t) => /\b[12][\s]?\d{2}[\s]?\d{2}[\s]?(?:\d{2}|2A|2B)[\s]?\d{3}[\s]?\d{3}[\s]?\d{2}\b/.test(t) },
  { raison: "ssn-us", trouve: (t) => /\b\d{3}-\d{2}-\d{4}\b/.test(t) },
  { raison: "vocabulaire", trouve: (t) => MOTS_A.some((r) => r.test(t)) },
];

export interface Classement {
  classe: Classe;
  raisons: string[];
}

/**
 * La classe d'un ensemble de textes. `personnel` : ces textes viennent de la vie du titulaire (toujours vrai pour
 * une requête de l'instance), donc au moins B.
 */
export function classer(textes: string[], personnel: boolean, sensibles: string[] = []): Classement {
  const raisons = new Set<string>();
  if (sensibles.length) raisons.add("marque-sensible");
  for (const t of textes) for (const d of DETECTEURS) if (d.trouve(t)) raisons.add(d.raison);
  if (raisons.size) return { classe: "A", raisons: [...raisons] };
  return { classe: personnel ? "B" : "C", raisons: [] };
}

/** Pour les essais et le contrôle de sortie : un texte contient-il encore une donnée de classe A ? */
export function contientA(texte: string): boolean {
  return DETECTEURS.some((d) => d.trouve(texte));
}
