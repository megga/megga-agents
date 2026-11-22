// Aucun mot de passe, code ni numéro de carte n'est retenu (docs/clone-agent/03, « Les cas difficiles »). Un message de
// l'accueil qui en contient un est remplacé en entier, avant tout : il n'entre ni dans le fil du modèle (même maison), ni
// dans la conversation gardée, ni dans le modèle de soi. Le titulaire voit ce qui a été gardé à sa place.
//
// Les mêmes mots que le noyau Python (noyau/memoire.py, noyau/fil.py) et les mêmes jetons (noyau/garde.py).

const MOTS = /mots? de passe|\bmdp\b|password|passcode|passwort|contrase[ñn]a|code d'acc[eè]s|code secret|code de connexion|\bcode pin\b|\bpin\b|\botp\b/i;
const CLES = [/\bsk-[A-Za-z0-9_-]{16,}/, /\b(?:xi|sk|pk|rk)_[A-Za-z0-9]{20,}/, /\bEAA[A-Za-z0-9]{30,}/, /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/\S+/i];
/** Une longue suite de lettres ET de chiffres, sans espace : un jeton, pas un mot. */
const JETON = /\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{40,}\b/;

/** Numéro de carte : 13 à 19 chiffres et clé de Luhn. */
function carte(t: string): boolean {
  for (const m of t.matchAll(/\b(?:\d[ .-]?){12,18}\d\b/g)) {
    const s = m[0].replace(/\D/g, "");
    let somme = 0;
    for (let i = 0; i < s.length; i++) {
      let d = Number(s[s.length - 1 - i]);
      if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
      somme += d;
    }
    if (somme % 10 === 0) return true;
  }
  return false;
}

/**
 * Ce qui est gardé à la place. Sans aucun mot de la classe A (passerelle/src/classes.ts) : sinon, ce texte seul garderait
 * tout le reste de l'accueil sur les modèles maison (une tâche passée par eux y reste).
 */
export const RETIRE: Record<string, string> = {
  fr: "[Message retiré : il contenait un secret.]",
  en: "[Message removed: it contained a secret.]",
};

/** Un message contient-il un secret ? */
export function contientSecret(t: string): boolean {
  const sansAdresses = t.replace(/https?:\/\/[^\s?#]+/gi, " ");
  return MOTS.test(t) || CLES.some((r) => r.test(t)) || JETON.test(sansAdresses) || carte(t);
}

/** Le message tel qu'il sera gardé et lu : en entier, ou remplacé s'il contient un secret. */
export function sansSecret(t: string, langue = "fr"): { texte: string; retire: boolean } {
  return contientSecret(t) ? { texte: RETIRE[langue] ?? RETIRE.fr, retire: true } : { texte: t, retire: false };
}
