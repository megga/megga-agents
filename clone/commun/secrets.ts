// Aucun mot de passe, code ni numéro de carte n'est retenu (docs/clone-agent/03, « Les cas difficiles »). Un message de
// l'accueil qui en contient un est remplacé en entier, avant tout : il n'entre ni dans le fil du modèle (même maison), ni
// dans la conversation gardée, ni dans le modèle de soi. Le titulaire voit ce qui a été gardé à sa place.
//
// Les clés et jetons de la passerelle (passerelle/src/classes.ts), plus les formes larges et le motif général du noyau
// Python (noyau/garde.py) ; les mots du noyau (noyau/memoire.py), mais suivis d'une valeur : un message entier est en jeu
// ici, pas un souvenir.

import { suitesCarte, trouveCle } from "../passerelle/src/classes";

// Un mot de secret suivi de sa valeur : « mon mot de passe Gmail est Tournesol-8841 », « mdp : chat », « code PIN 4821 ».
// Le mot seul n'est pas un secret : « je déteste réinitialiser mes mots de passe » est une corvée, « les mots de passe :
// je les oublie » une plainte, « le Dr Pin à 14h30 » un rendez-vous, « le mot de passe est-il obligatoire ? » une question.
// Une phrase coupée par des retours à la ligne est lue comme une seule : « mot de\npasse : chat123 », « mot de passe\nGmail\nest
// Tournesol-8841 ». Un élément de liste (« - », « • », « 1. ») ouvre une autre phrase.

/** Les mots qui ne laissent aucun doute : la valeur peut les suivre directement (« code PIN 4821 »). */
const FORTS = String.raw`mot de passe|mdp|password|passwort|passcode|contrase[ñn]a|otp|code (?:d'acc[eè]s|secret|de connexion|pin|wi-?fi|de v[ée]rification|de validation|de confirmation|de s[ée]curit[ée]|de (?:ma |la )?carte|re[çc]u|sms|à usage unique)`;
/** Les mêmes au pluriel, et « pin » ou « code » seuls : seulement avec « est », « : » ou « = », et une valeur à chiffres. */
const FAIBLES = String.raw`mots de passe|passwords|pin|code`;
/** Entre les mots d'un même secret, une espace, une tabulation ou un retour à la ligne : « mot de\npasse ». */
const MOT = new RegExp(String.raw`\b(?:(${FORTS})|(${FAIBLES}))\b`.replace(/ /g, String.raw`\s+`), "gi");
/** Ce que « code » désigne sans être un secret. */
const CODES_PUBLICS = /\b(?:postal|promo|promotionnel|source|naf|ape|couleur|barre|barres|route|civil|p[ée]nal|travail|vestimentaire)\b/i;
/** Ce qui suit « : » ou « est » sans être une valeur : la suite d'une phrase. */
const MOTS_VIDES = new Set(["je", "j", "tu", "il", "elle", "on", "nous", "vous", "ils", "elles", "le", "la", "les", "un", "une", "des", "du", "de", "à", "a", "au", "aux", "pas", "plus", "trop", "très", "tout", "tous", "toujours", "jamais", "souvent", "obligatoire", "nécessaire", "oublié", "perdu", "faux", "bon", "mauvais", "simple", "compliqué", "the", "a", "an", "not", "too", "always", "never", "required", "wrong"]);

const chiffre = (v: string) => /\d/.test(v);
/** La valeur est-elle la fin de la phrase (rien qu'une ponctuation après) ? */
const finDePhrase = (suite: string) => /^ *(?:[.!?…,;)\]]|$)/.test(suite);
/** Ou la fin de sa ligne, la suivante ouvrant une autre phrase : « c'est tournesol », puis « Fais-moi le point. » à la ligne. */
const finDeLigne = (suite: string) => /^ *\n(?!\p{Ll})/u.test(suite);
/** Seule sur sa ligne : « Mot de passe », puis « Tournesol-8841 » à la ligne, comme dans une fiche copiée. */
const seuleSurSaLigne = (suite: string) => /^["»'”]? *(?:\n|$)/.test(suite);
/** Un élément de liste en tête de ligne : « - acheter du pain », « • appeler Marc », « 2. relancer ». */
const LISTE = /\n(?=(?:[-*•·–—]|\d{1,2}[.)]|[a-z]\)) )/;

/**
 * Le texte en phrases : une suite d'espaces ou de tabulations vaut une espace, plusieurs retours à la ligne (« \r\n »
 * compris) en valent un, et chaque élément de liste commence une autre phrase.
 */
function phrases(t: string): string[] {
  return t
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n\s*/g, "\n")
    .trim()
    .split(LISTE);
}

function valeurApres(t: string, i: number, fort: boolean): boolean {
  const reste = t.slice(i, i + 120);
  // Avec « est », « c'est », « : » ou « = », après quatre mots au plus : « mot de passe de la banque est … ».
  // Les mots entre deux peuvent passer à la ligne : « mot de passe\nGmail\nest Tournesol-8841 ».
  const avec = reste.match(/^((?:\s+[^\s:=.,;!?]+){0,4}?)(?:\s+(?:est|c'est|cest|sera|is|ist|es)\s+|\s*[:=]\s*)["«'“]?([^\s"»'”]+)(.*)$/is);
  if (avec) {
    const entre = avec[1];
    const v = avec[2].replace(/[.,;!?…)\]]+$/, "");
    if (!fort && CODES_PUBLICS.test(entre)) return false;
    if (v.length >= 3 && !v.startsWith("-") && !MOTS_VIDES.has(v.toLowerCase()) && !/^[jlnmtsd]'/i.test(v)) {
      if (chiffre(v) || /[@#$%&*!?+=_-]/.test(v)) return true;
      // Des lettres seules : une valeur seulement si la phrase s'arrête là (« mon mot de passe c'est tournesol »).
      if (fort && (finDePhrase(avec[3]) || finDeLigne(avec[3]))) return true;
    }
  }
  if (!fort) return false;
  // Directement après le mot : « code PIN 4821 », « mot de passe Soleil ».
  const direct = reste.match(/^(\s+)["«'“]?([^\s"»'”]+)(.*)$/s);
  if (!direct) return false;
  const v = direct[2].replace(/[.,;!?…)\]]+$/, "");
  if (v.length < 4 || MOTS_VIDES.has(v.toLowerCase())) return false;
  const aChiffres = chiffre(v) && (/[A-Za-z]|^\d{4,8}$/.test(v) || v.length >= 6);
  // À la ligne, sans « est » ni « : » : une valeur à chiffres, seule sur sa ligne. Une majuscule en tête de ligne ne dit rien.
  if (direct[1].includes("\n")) return aChiffres && seuleSurSaLigne(direct[3]);
  return chiffre(v) ? aChiffres : /^\p{Lu}/u.test(v) && finDePhrase(direct[3]);
}

function motSuiviDeValeur(t: string): boolean {
  for (const p of phrases(t)) for (const m of p.matchAll(MOT)) if (valeurApres(p, m.index + m[0].length, !!m[1])) return true;
  return false;
}

/**
 * Avec les clés de la passerelle (trouveCle, passerelle/src/classes.ts), des formes plus larges : ici, un faux positif retire
 * un message, il ne renvoie pas une tâche entière aux modèles maison.
 */
const LARGES = [
  /\bsk-[A-Za-z0-9_-]{16}/,
  /\b(?:xi|sk|pk|rk)_[A-Za-z0-9]{20}/,
  /\bEAA[A-Za-z0-9]{30}/,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/\S/i,
];
/**
 * Une longue suite de lettres ET de chiffres, sans espace : un jeton, pas un mot. Chaque suite est lue une fois, sans les
 * tirets qui la bordent.
 */
function jeton(t: string): boolean {
  for (const m of t.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{40,}/g)) {
    const s = m[0];
    let i = 0;
    let j = s.length;
    while (s[i] === "-") i++;
    while (j > i && s[j - 1] === "-") j--;
    if (j - i < 40) continue;
    const coeur = s.slice(i, j);
    if (/[A-Za-z]/.test(coeur) && /\d/.test(coeur)) return true;
  }
  return false;
}
/** Une adresse de page, avec ou sans « https:// » : ses identifiants longs ne sont pas des jetons. */
const ADRESSE = /(?<![\w.-])(?:https?:\/\/)?(?:[\w-]{1,63}\.){1,20}[a-z]{2,63}\/[^\s?#]*/gi;

/** Numéro de carte : 13 à 19 chiffres (comme la passerelle), commençant par 2 à 6 comme les cartes, et clé de Luhn. */
function carte(t: string): boolean {
  // Chaque suite de groupes du passage trouvé : un code de trois chiffres collé au numéro (« … 1111 123 ») ne le cache pas.
  for (const s of [...t.matchAll(/\b(?:\d[ .-]?){12,18}\d\b/g)].flatMap((m) => suitesCarte(m[0]))) {
    if (!/^[2-6]\d{12,18}$/.test(s)) continue;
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

/** La réponse du clone à un message retiré, écrite sans modèle : rien n'est lu, rien n'est facturé. */
export const REPONSE_RETIRE: Record<string, string> = {
  fr: "Je ne garde jamais un secret : votre message a été retiré.",
  en: "I never keep a secret: your message was removed.",
};

/** Les marques d'emphase du Markdown (gras, italique, barré, code en ligne), retirées pour la seconde lecture (W10). */
const EMPHASE = /[*_~`]/g;
/**
 * Une puce « * » en tête de ligne, après des blancs, suivie d'un blanc : gardée comme puce (« - ») avant que l'emphase ne soit
 * retirée, pour qu'un élément de liste ouvre toujours une autre phrase (LISTE), comme à la première lecture (W10, seconde
 * relecture du 11.12.2026).
 */
const PUCE = /^([^\S\n]*)\*(?=[^\S\n])/gm;

/**
 * Un message contient-il un secret ? Lu tel quel, puis comme un lecteur le lit, sans ses marques d'emphase (EMPHASE), ses
 * puces gardées (PUCE) : la seconde lecture ne fait qu'ajouter des secrets trouvés, jamais en retirer.
 */
export function contientSecret(brut: string): boolean {
  const t = brut.normalize("NFC");
  return secretDans(t) || secretDans(t.replace(PUCE, "$1-").replace(EMPHASE, ""));
}

function secretDans(nfc: string): boolean {
  // L'apostrophe des claviers Apple (’) vaut l'autre.
  const t = nfc.replace(/[’‘`]/g, "'");
  return motSuiviDeValeur(t) || trouveCle(t) || LARGES.some((r) => r.test(t)) || jeton(t.replace(ADRESSE, " ")) || carte(t);
}

/**
 * La ligne qui suit un texte lu comme une ligne : elle n'ouvre ni une phrase en minuscule, ni un élément de liste, et ne
 * porte aucune valeur.
 */
const LIGNE_SUIVANTE = "\n.";

/**
 * Un texte isolé d'une réponse lue (un titre, une description, un bloc ; lus par le relais, textesLus de commun/coupes.ts,
 * W10, troisième relecture du 11.12.2026) contient-il un secret ? Lu comme une ligne suivie d'une autre dans un texte plus
 * long, jamais comme la fin d'un message : un titre s'arrête toujours après son dernier mot. Le reste de la recherche ne
 * change pas (contientSecret).
 */
export function contientSecretEnLigne(brut: string): boolean {
  return contientSecret(brut + LIGNE_SUIVANTE);
}

/** Le message tel qu'il sera gardé et lu : en entier, ou remplacé s'il contient un secret. */
export function sansSecret(t: string, langue = "fr"): { texte: string; retire: boolean } {
  return contientSecret(t) ? { texte: RETIRE[langue] ?? RETIRE.fr, retire: true } : { texte: t, retire: false };
}
