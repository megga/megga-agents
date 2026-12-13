// Les champs d'Odoo relus avant tout appel (choix de Julien du 13.12.2026, docs/clone-agent/27-applications-a-cle.md) : un
// domaine, un tri, une méthode et ses arguments nommés. Des contrôles purs, appelés par le Worker d'applications
// (applications/src/moteur.ts, arguments_) et par l'instance (src/titulaire/tiers.ts, ecritureDuSas), sur la même règle.
// Les valeurs d'une écriture se relisent avec les champs du modèle, lus chez l'éditeur : par le Worker seul
// (applications/src/valeurs.ts). Dans le doute, refuser.

import { relusDe, type ApplicationCle, type Relu } from "./applications";

/** Les chaînes qui lient les conditions d'un domaine. */
const LIENS = new Set(["&", "|", "!"]);
/** Les opérateurs refusés, blancs ôtés et en minuscules. */
const OPERATEURS_REFUSES = new Set(["any", "notany", "any!", "notany!"]);

/** Un texte JSON lu, ou la valeur telle quelle ; undefined pour un texte illisible. */
function lu(v: unknown): { v: unknown } | undefined {
  if (typeof v !== "string") return { v };
  try {
    return { v: JSON.parse(v) };
  } catch {
    return undefined;
  }
}

/** Vide : absent, null ou une chaîne vide. L'intégration n'envoie alors rien. */
const vide = (v: unknown) => v === undefined || v === null || v === "";

/**
 * Un domaine : une liste de conditions [champ, opérateur, valeur] et de liens « & », « | », « ! », en texte JSON ou en
 * liste. Le champ est un texte sans « . » : une condition ne porte que sur un champ du modèle lui-même. L'opérateur est un
 * texte, hors de any, not any, any! et not any! (blancs ôtés, en minuscules). Vide, il passe ; illisible, ou toute autre
 * forme, il est refusé.
 */
export function domaineSur(v: unknown): boolean {
  if (vide(v)) return true;
  const d = lu(v);
  if (!d || !Array.isArray(d.v)) return false;
  return d.v.every(
    (c) =>
      (typeof c === "string" && LIENS.has(c)) ||
      (Array.isArray(c) &&
        c.length === 3 &&
        typeof c[0] === "string" &&
        !c[0].includes(".") &&
        typeof c[1] === "string" &&
        !OPERATEURS_REFUSES.has(c[1].replace(/\s+/g, "").toLowerCase())),
  );
}

/** Un tri : un texte sans « . ». Vide, il passe ; tout autre type est refusé. */
export const triSur = (v: unknown): boolean => vide(v) || (typeof v === "string" && !v.includes("."));

/** Les méthodes d'un bouton : action_ ou button_, puis des minuscules, des chiffres et « _ ». */
const BOUTON = /^(action|button)_[a-z0-9_]+$/;
/** Les seules autres méthodes permises. */
const METHODES = new Set(["message_subscribe", "message_unsubscribe", "toggle_active"]);
/** Les méthodes de bouton refusées. */
const METHODES_REFUSEES = new Set(["action_create_payments"]);

/** Une méthode appelée : exactement un bouton (BOUTON) ou l'une de METHODES, sans blanc autour, hors de METHODES_REFUSEES. */
export const methodeSure = (v: unknown): boolean => typeof v === "string" && (BOUTON.test(v) || METHODES.has(v)) && !METHODES_REFUSEES.has(v);

/**
 * Les arguments nommés d'une méthode : un objet, en texte JSON ou tel quel, sans clé « context » (blancs ôtés, en
 * minuscules). Vide, il passe ; illisible ou d'une autre forme, il est refusé.
 */
export function optionsSures(v: unknown): boolean {
  if (vide(v)) return true;
  const o = lu(v);
  if (!o || typeof o.v !== "object" || o.v === null || Array.isArray(o.v)) return false;
  return !Object.keys(o.v).some((k) => k.replace(/\s+/g, "").toLowerCase() === "context");
}

/** Une valeur permise pour sa règle. Les valeurs d'une écriture (« valeurs ») ne se relisent qu'avec Odoo : ici, elles passent. */
export function reluSur(regle: Relu, v: unknown): boolean {
  switch (regle) {
    case "domaine":
      return domaineSur(v);
    case "tri":
      return triSur(v);
    case "methode":
      return methodeSure(v);
    case "options":
      return optionsSures(v);
    case "valeurs":
      return true;
  }
}

/** Le premier champ relu d'une action (ApplicationCle.relus) dont la valeur donnée est refusée ; undefined sinon. */
export function champRefuse(a: ApplicationCle, action: string, args: Record<string, unknown>): string | undefined {
  return Object.entries(relusDe(a, action)).find(([k, regle]) => Object.hasOwn(args, k) && !reluSur(regle, args[k]))?.[0];
}
