// Aucun mot de passe, code ni numéro de carte n'est retenu (docs/clone-agent/03, « Les cas difficiles »). Un message de
// l'accueil qui en contient un est remplacé en entier, avant tout : il n'entre ni dans le fil du modèle (même maison), ni
// dans la conversation gardée, ni dans le modèle de soi. Le titulaire voit ce qui a été gardé à sa place.
//
// Les mêmes clés et jetons que le noyau Python (noyau/garde.py) ; les mots du noyau (noyau/memoire.py), mais suivis d'une
// valeur : un message entier est en jeu ici, pas un souvenir.

// Un mot de secret suivi de sa valeur : « mon mot de passe Gmail est Tournesol-8841 », « mdp : chat », « code PIN 4821 ».
// Le mot seul n'est pas un secret : « je déteste réinitialiser mes mots de passe » est une corvée, « le pin des Landes »
// un arbre.
const MOT = String.raw`(?:mots? de passe|mdp|password|passwort|passcode|contrase[ñn]a|code d'acc[eè]s|code secret|code de connexion|code pin|pin|otp)`;
const AVEC_VALEUR = [
  // Le mot, quatre mots au plus, puis « est », « : » ou « = », puis une valeur avec un chiffre ou un signe.
  new RegExp(String.raw`\b${MOT}\b(?:\s+[^\s:=]+){0,4}?\s*(?:\b(?:est|c'est|sera|is|ist|es)\b|[:=])\s*["«'“]?(?=[^\s"»'”]*[\d@#$%&*!?+=_-])[^\s"»'”]{3,}`, "i"),
  // Après « : » ou « = », n'importe quelle valeur : « password: hunter ».
  new RegExp(String.raw`\b${MOT}\b\s*[:=]\s*\S+`, "i"),
  // Le mot puis directement une valeur avec des chiffres : « code PIN 4821 », « mot de passe Tournesol-8841 ».
  new RegExp(String.raw`\b${MOT}\b\s+["«'“]?(?=\S*\d)[^\s"»'”]{4,}`, "i"),
];
const CLES = [/\bsk-[A-Za-z0-9_-]{16,}/, /\b(?:xi|sk|pk|rk)_[A-Za-z0-9]{20,}/, /\bEAA[A-Za-z0-9]{30,}/, /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/\S+/i];
/** Une longue suite de lettres ET de chiffres, sans espace : un jeton, pas un mot. */
const JETON = /\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{40,}\b/;

/** Numéro de carte : 15 ou 16 chiffres, commençant par 2 à 6 comme les cartes, et clé de Luhn. */
function carte(t: string): boolean {
  for (const m of t.matchAll(/\b(?:\d[ .-]?){14,15}\d\b/g)) {
    const s = m[0].replace(/\D/g, "");
    if (!/^[2-6]/.test(s)) continue;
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
  return AVEC_VALEUR.some((r) => r.test(t)) || CLES.some((r) => r.test(t)) || JETON.test(sansAdresses) || carte(t);
}

/** Le message tel qu'il sera gardé et lu : en entier, ou remplacé s'il contient un secret. */
export function sansSecret(t: string, langue = "fr"): { texte: string; retire: boolean } {
  return contientSecret(t) ? { texte: RETIRE[langue] ?? RETIRE.fr, retire: true } : { texte: t, retire: false };
}
