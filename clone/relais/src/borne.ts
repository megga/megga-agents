// La borne des réponses d'outils tiers (W5, seconde relecture, choix de Julien du 08.12.2026) : commune aux trois voies du relais
// (serveur MCP, fournisseur de connexions, application à clé). Les secrets sont cherchés sur tout le texte reçu, avant toute
// coupe à la borne : un secret à cheval sur elle ne passe pas à moitié. Ce texte est la réponse entière ; ou, quand une lecture
// de workflow demande une coupe fermée (W10, commun/coupes.ts), la réponse coupée. Une réponse en JSON est cherchée aussi sur
// ce qu'elle donne à lire (contientSecretLu, relevé du 11.12.2026, choix de Julien), sur les trois voies. La coupe à la borne
// se dit par un drapeau à part (`tronque`), jamais dans le texte, que les données pourraient contrefaire.

import type { ReponseTiers } from "../../commun/tiers";
import { contientSecret, contientSecretLu } from "../../commun/secrets";

export const TEXTE_MAX = 20_000;
/** Le recul au plus, pour couper sur une virgule, une espace ou un retour à la ligne plutôt qu'au milieu d'une valeur. */
const RECUL = 2_000;

const haute = (x: number) => x >= 0xd800 && x <= 0xdbff;

/**
 * Un texte borné à `max` signes : tel quel s'il tient ; sinon coupé à la dernière virgule, espace ou retour à la ligne des
 * RECUL derniers signes, ou, sans eux, à la borne, jamais au milieu d'une paire de substitution.
 */
export function couper(s: string, max = TEXTE_MAX): { texte: string; tronque: boolean } {
  if (s.length <= max) return { texte: s, tronque: false };
  let n = max;
  const sep = Math.max(s.lastIndexOf(",", n - 1), s.lastIndexOf(" ", n - 1), s.lastIndexOf("\n", n - 1));
  if (sep > 0 && sep >= n - RECUL) n = sep;
  else if (haute(s.charCodeAt(n - 1))) n--;
  return { texte: s.slice(0, n), tronque: true };
}

/** Un texte de réponse en JSON (une liste, un objet, une chaîne), lu comme tel ; sinon rien. */
export function valeurJson(t: string): unknown {
  if (!/^\s*[[{"]/.test(t)) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

/**
 * La réponse rendue à l'instance : un secret dans le texte entier (tel quel, ou ramené à ses formes simples comme l'instance le
 * lit), ou dans ce que la réponse donne à lire, et rien n'en part, seulement le drapeau `secret` (l'instance la remplace comme
 * un secret trouvé chez elle) ; sinon le texte borné, avec `tronque` s'il a été coupé. `lues` : les valeurs JSON de la réponse,
 * déjà lues par la voie (une par texte d'un serveur MCP, la donnée du fournisseur) ; sans elles, le texte s'il est du JSON
 * (valeurJson). Une valeur trop profonde fait échouer l'appel, « incertain » (commun/coupes.ts, PROFONDEUR_REPONSE).
 */
export function reponseBornee(texte: string, erreur: boolean, lues?: readonly unknown[], max = TEXTE_MAX): ReponseTiers {
  const valeurs = lues ?? [valeurJson(texte)];
  if (contientSecret(texte) || contientSecret(texte.normalize("NFKC")) || valeurs.some((v) => v !== undefined && contientSecretLu(v)))
    return { texte: "", erreur, secret: true };
  const c = couper(texte, max);
  return { texte: c.texte, erreur, ...(c.tronque ? { tronque: true } : {}) };
}
