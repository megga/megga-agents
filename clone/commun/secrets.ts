// Aucun mot de passe, code ni numéro de carte n'est retenu (docs/clone-agent/03, « Les cas difficiles »). Un message de
// l'accueil qui en contient un est remplacé en entier, avant tout : il n'entre ni dans le fil du modèle (même maison), ni
// dans la conversation gardée, ni dans le modèle de soi. Le titulaire voit ce qui a été gardé à sa place.
//
// Les clés et jetons de la passerelle (passerelle/src/classes.ts), plus les formes larges et le motif général du noyau
// Python (noyau/garde.py) ; les mots du noyau (noyau/memoire.py), mais suivis d'une valeur : un message entier est en jeu
// ici, pas un souvenir.
//
// Les lectures ajoutées le 11.12.2026 (relevé sur le dépôt, choix de Julien) : le texte est lu aussi tel qu'un lecteur le
// voit autrement (sans signes invisibles, échappements décodés, HTML rendu, tableau en lignes, clé lue comme son libellé…),
// et la recherche d'aujourd'hui décide sur chaque lecture. Chacune ne fait qu'ajouter des secrets trouvés, jamais en retirer.
// Le relais lit de même ce qu'une réponse JSON donne à lire (contientSecretLu).

import { BORNE_SECRETS, LECTURE_MAX, lectureDesSignes, suitesCarte, trouveCle } from "../passerelle/src/classes";
import { lectureReponse } from "./coupes";
import { enForme } from "./formes-unicode";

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
/** La marque d'un élément de liste : « - », « • », « 2. », « a) ». */
const MARQUE = String.raw`(?:[-*•·–—]|\d{1,2}[.)]|[a-z]\))`;
/** Un élément de liste en tête de ligne : « - acheter du pain », « • appeler Marc », « 2. relancer ». */
const LISTE = new RegExp(String.raw`\n(?=${MARQUE} )`);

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
 * relecture du 11.12.2026). Ses blancs s'arrêtent à la fin de ligne, quel que soit le signe qui la marque (\n, \r, U+2028,
 * U+2029).
 */
const PUCE = /^([^\S\n\r\u2028\u2029]*)\*(?=[^\S\n])/gm;

/**
 * Un message contient-il un secret ? Lu tel quel, puis comme un lecteur le lit, sans ses marques d'emphase (EMPHASE), ses
 * puces gardées (PUCE) : la seconde lecture ne fait qu'ajouter des secrets trouvés, jamais en retirer. Puis chacune des autres
 * lectures du texte (lectures, relevé du 11.12.2026), lue de même : elles aussi ne font qu'ajouter. Un message en JSON est lu
 * aussi pour ce qu'il donne à lire, comme une réponse au relais (secretLu) : ses chaînes décodées, chacune sur sa ligne. Un
 * message en cellules entre guillemets (tableauCsv) qui ne se lit pas lui-même en JSON est lu de même, comme une liste de
 * listes. Un message que la recherche ne peut pas lire jusqu'au bout (trop profond) compte comme un secret ; elle ne lève
 * jamais.
 */
export function contientSecret(brut: string): boolean {
  try {
    const deja = new DejaLus();
    if (chercher(brut, deja)) return true;
    const relus = new Relus();
    const json = jsonDans(brut);
    // Un message en JSON plus profond que PROFONDEUR_REPONSE compte comme un secret, entier ou glissé dans un texte (secretLu).
    if (json !== undefined && json !== RELUS_DEPASSE && secretLu(json.valeur, deja, relus, 0, true)) return true;
    if (json !== undefined && json !== RELUS_DEPASSE && !json.tranche) return false;
    const csv = tableauCsv(brut);
    return csv !== undefined && secretLu(csv, deja, relus);
  } catch {
    // Un message illisible compte comme un secret : la recherche ne lève jamais, il n'est ni gardé ni relu.
    return true;
  }
}

/** Les signes qui séparent deux cellules (tableauCsv). */
const SEPARATEURS_CSV = new Set([",", ";", "\t"]);
/**
 * Un texte en cellules (RFC 4180, « "" » pour un guillemet), séparées par « , », « ; » ou une tabulation, lu ligne par
 * ligne : chaque ligne en cellules, l'ensemble lu comme une liste de listes. Une ligne finit par « \n », « \r\n » ou « \r »
 * seul ; une cellule entre guillemets peut en contenir. Les espaces et les tabulations sont sautés avant une cellule et après
 * son guillemet fermant ; une tabulation sautée là, sans autre séparateur après elle, sépare deux cellules. Une ligne est
 * gardée si elle a au moins une cellule entre guillemets et au moins deux cellules ; une cellule sans guillemets va jusqu'au
 * séparateur, sans guillemet en elle, sans les espaces qui la finissent, et peut être vide (« "a", »). Une ligne hors de
 * cette forme est ignorée jusqu'à sa fin, les autres restent ; une cellule entre guillemets jamais fermée l'est jusqu'à la fin
 * du texte. Le BOM en tête est retiré. Sans ligne gardée, rien. Lu d'un seul passage, chaque signe une fois.
 */
function tableauCsv(t: string): string[][] | undefined {
  if (!t.includes('"')) return undefined;
  const lignes: string[][] = [];
  const n = t.length;
  let j = t.charCodeAt(0) === 0xfeff ? 1 : 0;
  /** Les espaces et les tabulations sautés ; une tabulation sautée ? */
  const blancs = () => {
    let tab = false;
    while (t[j] === " " || t[j] === "\t") tab = t[j++] === "\t" || tab;
    return tab;
  };
  const finDeLigne = (c: string | undefined) => c === undefined || c === "\n" || c === "\r";
  while (j < n) {
    const ligne: string[] = [];
    let citee = false;
    let horsForme = false;
    blancs();
    for (;;) {
      let cellule = "";
      let tab = false;
      if (t[j] === '"') {
        citee = true;
        let a = ++j;
        for (;;) {
          const c = t[j];
          if (c === undefined) {
            horsForme = true;
            break;
          }
          if (c === '"') {
            cellule += t.slice(a, j);
            if (t[j + 1] !== '"') break;
            cellule += '"';
            a = j += 2;
            continue;
          }
          j++;
        }
        if (horsForme) break;
        j++;
        tab = blancs();
      } else {
        const a = j;
        while (!finDeLigne(t[j]) && !SEPARATEURS_CSV.has(t[j]) && t[j] !== '"') j++;
        if (t[j] === '"') {
          horsForme = true;
          break;
        }
        cellule = t.slice(a, j).trimEnd();
      }
      ligne.push(cellule);
      if (finDeLigne(t[j])) break;
      if (SEPARATEURS_CSV.has(t[j])) {
        j++;
        blancs();
      } else if (!tab) {
        horsForme = true;
        break;
      }
    }
    // Le reste d'une ligne hors forme, sauté.
    if (horsForme) while (!finDeLigne(t[j])) j++;
    else if (citee && ligne.length >= 2) lignes.push(ligne);
    if (t[j] === "\r") j++;
    if (t[j] === "\n") j++;
  }
  return lignes.length ? lignes : undefined;
}

/** Le début d'un texte en JSON : une liste, un objet, une chaîne. */
const DEBUT_JSON = /^\s*[[{"]/;
/** Un texte en JSON (une liste, un objet, une chaîne), lu comme tel ; sinon rien. */
function enJson(t: string): unknown {
  if (!DEBUT_JSON.test(t)) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}

/** Les blancs du JSON. */
const BLANCS_JSON = /^[ \t\n\r]*$/;
/**
 * Le JSON glissé dans un texte : la tranche du premier « { » ou « [ » au dernier « } » ou « ] » de même sorte, avec un texte,
 * un BOM, une espace insécable ou une clôture « ```json » avant elle, ou un texte après. Une tranche entourée de blancs du
 * JSON seulement est le texte lui-même, lu par enJson : rien.
 */
function trancheJson(t: string): string | undefined {
  const a = t.search(/[[{]/);
  if (a < 0) return undefined;
  const b = t.lastIndexOf(t[a] === "{" ? "}" : "]");
  if (b < a) return undefined;
  return BLANCS_JSON.test(t.slice(0, a)) && BLANCS_JSON.test(t.slice(b + 1)) ? undefined : t.slice(a, b + 1);
}

/** Le compte des chaînes lues en JSON dépassé (Relus), dit par jsonDans. */
const RELUS_DEPASSE = Symbol("relus dépassé");

/**
 * Le JSON d'un texte : le texte lu en JSON (enJson), sinon sa tranche JSON (trancheJson, `tranche`). `relus` compte chaque
 * lecture tentée ; RELUS_DEPASSE : le compte est dépassé.
 */
function jsonDans(t: string, relus?: Relus): { valeur: unknown; tranche: boolean } | typeof RELUS_DEPASSE | undefined {
  const essais = [t, trancheJson(t)];
  for (let i = 0; i < essais.length; i++) {
    const essai = essais[i];
    if (essai === undefined || !DEBUT_JSON.test(essai)) continue;
    const aLire = relus ? relus.prendre(essai) : true;
    if (aLire === null) return RELUS_DEPASSE;
    if (!aLire) continue;
    const valeur = enJson(essai);
    if (valeur !== undefined) return { valeur, tranche: i > 0 };
  }
  return undefined;
}

/** contientSecret, dans une recherche qui en fait plusieurs : `deja`, les textes qu'elle a déjà lus sans secret (DejaLus). */
function chercher(brut: string, deja?: DejaLus): boolean {
  const t = enForme(brut, "NFC");
  if (lu(t, deja)) return true;
  for (const v of lectures(t)) if (lu(enForme(v, "NFC"), deja)) return true;
  return false;
}

/**
 * Un texte lu tel quel, puis sans ses marques d'emphase, ses puces gardées (W10) : la seconde lecture seulement si elle change
 * le texte. Un texte que la même recherche a déjà lu n'est pas relu (DejaLus).
 */
function lu(nfc: string, deja?: DejaLus): boolean {
  if (deja?.vu(nfc)) return false;
  if (secretDans(nfc)) return true;
  const sansEmphase = nfc.replace(PUCE, "$1-").replace(EMPHASE, "");
  return sansEmphase !== nfc && secretDans(sansEmphase);
}

/**
 * Les textes déjà lus pendant une même recherche (un appel de secretDansReponse ou de contientSecretLu), jamais d'une recherche
 * à l'autre (mesure de performance du 12.12.2026). Un texte lu avec un secret arrête la recherche : un texte déjà vu a donc été
 * lu sans secret, et le relire rendrait la même réponse. Seuls les textes d'au moins DEJA_MIN signes sont retenus (un texte
 * court se relit vite), au plus DEJA_MAX signes en tout : au-delà, les plus anciens sont oubliés. Un texte oublié ou jamais
 * retenu est relu, comme avant.
 */
const DEJA_MIN = 1000;
const DEJA_MAX = 4_000_000;
class DejaLus {
  private readonly lus = new Set<string>();
  private signes = 0;
  /** `t` a-t-il déjà été lu ? Sinon, il est retenu s'il est assez long, à la place des plus anciens s'il le faut. */
  vu(t: string): boolean {
    if (this.lus.has(t)) return true;
    if (t.length < DEJA_MIN || t.length > DEJA_MAX) return false;
    for (const ancien of this.lus) {
      if (this.signes + t.length <= DEJA_MAX) break;
      this.lus.delete(ancien);
      this.signes -= ancien.length;
    }
    this.lus.add(t);
    this.signes += t.length;
    return false;
  }
}

function secretDans(nfc: string): boolean {
  // L'apostrophe des claviers Apple (’) vaut l'autre.
  const t = nfc.replace(/[’‘`]/g, "'");
  // La clé est cherchée avec la borne absolue de la lecture (BORNE_SECRETS). Avec la borne de la passerelle, un signe répété
  // qui gonfle (« ﷺ », « ㌖ ») vaudrait un secret, et viderait un message ou une réponse entière, une liste comprise. Un texte
  // de plus de LECTURE_MAX signes, ou dont la lecture en dépasse autant, reste un secret.
  return motSuiviDeValeur(t) || trouveCle(t, BORNE_SECRETS) || LARGES.some((r) => r.test(t)) || jeton(t.replace(ADRESSE, " ")) || carte(t);
}

// ---------- Les autres lectures d'un texte (relevé du 11.12.2026, choix de Julien) ----------
// Chacune est mesurée sur les textes ordinaires du dépôt avant d'être retenue ; chacune est faite sur le texte reçu, puis toutes
// l'une sur l'autre (enchaines). Toutes restent d'un coût proportionnel à la longueur du texte, quel qu'il soit.

/**
 * La ligne qui suit un texte lu comme une ligne : elle n'ouvre ni une phrase en minuscule, ni un élément de liste, et ne
 * porte aucune valeur.
 */
const LIGNE_SUIVANTE = "\n.";

/**
 * Les signes sans chasse : les formats (Cf : espaces et liants sans chasse, trait d'union conditionnel, marques de sens), le
 * liant de graphèmes, les remplissages hangûl et khmers, les séparateurs mongols et les sélecteurs de variante.
 */
const INVISIBLES = /[\p{Cf}\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u3164\uFE00-\uFE0F\uFFA0]/gu;
/** 1. Le texte sans ses signes invisibles (INVISIBLES), ses formes larges ramenées (NFKC) : « mot de passe： ». */
const sansInvisibles = (t: string) => enForme(t, "NFKC").replace(INVISIBLES, "");

/** Les entités nommées décodées : les signes d'un libellé, de sa valeur et de ce qui les sépare. */
const ENTITES = new Map(
  Object.entries({
    nbsp: " ", colon: ":", equals: "=", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", period: ".", comma: ",", semi: ";", hyphen: "-",
    dash: "-", ndash: "–", mdash: "—", lowbar: "_", ast: "*", num: "#", excl: "!", quest: "?", vert: "|", verbar: "|", Tab: "\t",
    NewLine: "\n", ZeroWidthSpace: "\u200B", shy: "\u00AD",
  }),
);
/** Le signe d'un point de code écrit en chiffres, ou rien s'il n'en est pas un. */
const signe = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

/**
 * 2. Les échappements décodés : les entités HTML (« &#58; », « &#x3A; », « &colon; »), « \u003a » et « \x3a » écrits, « %3A »,
 * « %3D » et « %20 », une ponctuation précédée d'une barre oblique inverse (« \: »).
 */
function decoder(t: string): string {
  return t
    .replace(/&#(\d{1,7});?/g, (_, n: string) => signe(Number(n)))
    .replace(/&#x([0-9a-f]{1,6});?/gi, (_, n: string) => signe(parseInt(n, 16)))
    .replace(/&([A-Za-z]{2,14});/g, (m, n: string) => ENTITES.get(n) ?? m)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, n: string) => signe(parseInt(n, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, n: string) => signe(parseInt(n, 16)))
    .replace(/%(3A|3D|20)/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\\([!-\/:-@[-`{-~])/g, "$1");
}

/** Une balise ou une entité : le texte est lu aussi rendu, comme une page. */
const BALISE_OU_ENTITE = /<\/?[A-Za-z][^<>]{0,1000}>|&[#A-Za-z]/;
/** Les balises d'un bloc, d'une ligne de tableau, d'une cellule, d'un libellé ou d'un choix : un retour à la ligne. */
const BLOCS =
  /<\/?(?:br|p|div|li|tr|td|th|h[1-6]|table|thead|tbody|tfoot|ul|ol|dl|dt|dd|section|article|header|footer|nav|aside|main|blockquote|pre|hr|caption|figure|figcaption|label|option|form|fieldset|legend|address|details|summary)\b[^<>]{0,1000}>/gi;
const BALISE = /<\/?[A-Za-z][^<>]{0,1000}>/g;
/** Ce qu'une page ne montre pas : un script, un style, un modèle, un dessin. */
const CACHE = /<(script|style|template|svg)\b/gi;
const FINS_CACHEES = new Map(["script", "style", "template", "svg"].map((n) => [n, new RegExp(`</${n}\\s*>`, "gi")]));

/** Les commentaires retirés, chacun jusqu'à sa fin ; un commentaire sans fin reste. */
function sansCommentaires(t: string): string {
  let sortie = "";
  let i = 0;
  for (let j = t.indexOf("<!--"); j >= 0; j = t.indexOf("<!--", i)) {
    const fin = t.indexOf("-->", j + 4);
    if (fin < 0) break;
    sortie += `${t.slice(i, j)} `;
    i = fin + 3;
  }
  return sortie + t.slice(i);
}

/** Ce qu'une page cache (CACHE), retiré jusqu'à sa balise fermante ; sans elle, seule la balise ouvrante l'est, ensuite. */
function sansCaches(t: string): string {
  let sortie = "";
  let i = 0;
  const sansFin = new Set<string>();
  CACHE.lastIndex = 0;
  for (let m = CACHE.exec(t); m; m = CACHE.exec(t)) {
    const nom = m[1].toLowerCase();
    if (sansFin.has(nom)) continue;
    const f = FINS_CACHEES.get(nom)!;
    f.lastIndex = CACHE.lastIndex;
    const fin = f.exec(t);
    if (!fin) {
      sansFin.add(nom);
      continue;
    }
    sortie += `${t.slice(i, m.index)}\n`;
    i = CACHE.lastIndex = fin.index + fin[0].length;
  }
  return sortie + t.slice(i);
}

/**
 * 3. Le HTML rendu, seulement si le texte a une balise ou une entité : sans ses commentaires ni ce qu'une page cache, chaque
 * bloc et chaque cellule sur sa ligne, les autres balises retirées, puis les entités décodées.
 */
function rendreHtml(t: string): string {
  if (!BALISE_OU_ENTITE.test(t)) return t;
  return decoder(sansCaches(sansCommentaires(t)).replace(BLOCS, "\n").replace(BALISE, ""));
}

/**
 * Une ligne de tableau Markdown : « | Mot de passe | … | ». Les blancs qui la précèdent peuvent compter d'autres fins de ligne
 * que « \n », 64 signes au plus en tout ; sans elles, ils n'ont pas de limite.
 */
const LIGNE_DE_TABLEAU = /^(?:[^\S\n]{0,64}|[^\S\n\r\u2028\u2029]*)\|.*\|[^\S\n]*$/gm;
/** 4. Chaque cellule d'une ligne de tableau sur sa ligne. */
const cellules = (t: string) => t.replace(LIGNE_DE_TABLEAU, (l) => l.split("|").map((c) => c.trim()).filter(Boolean).join("\n"));

/** Un élément de liste qui ne porte qu'un mot, seul sur sa ligne : « - Tournesol-8841 ». */
const VALEUR_EN_LISTE = new RegExp(String.raw`\n[^\S\n]*${MARQUE}[^\S\n]+(\S+)[^\S\n]*(?=\n|$)`, "g");
/** 5. Un tel élément rejoint la phrase d'avant, sans sa marque : « Mot de passe :\n- Tournesol-8841 ». */
const valeursRejointes = (t: string) => t.replace(VALEUR_EN_LISTE, "\n$1");

/** Le libellé lu d'une clé dont le nom finit par un mot de secret, en snake_case, kebab-case ou camelCase. */
const LIBELLES_CLES: readonly (readonly [RegExp, string])[] = [
  [/(?:password|passwd|pwd|passwort|mdp|mot[_-]?de[_-]?passe|contrase(?:n|ñ)a)$/i, "mot de passe"],
  [/passcode$/i, "passcode"],
  [/(?:^|[_.-])pin$/i, "code pin"],
  [/[a-z0-9]Pin$/, "code pin"],
  [/(?:^|[_.-])otp$/i, "otp"],
  [/[a-z0-9]Otp$/, "otp"],
];
/** Une valeur qui n'en est pas une : masquée, vide, une variable à remplacer, un nom de type. */
const VALEUR_VIDE =
  /^(?:\*+|x+|•+|\.+|…|-+|<[^>]*>|\$\{?[\w.]+\}?|\{\{.*\}\}|%\w+%|\[[^\]]*\]|null|none|nil|true|false|undefined|redacted|changeme|string|str|number|int|boolean|bool|optional)$/i;
/**
 * Une clé et sa valeur : « "password": "…" », « db_password: '…' », « motDePasse = 4821 », « :password => "…" ». La clé est
 * citée ou non ; « : » est collé à la clé, « = » et « => » le sont ou non (jamais « == ») ; la valeur est citée, ou nue,
 * commençant par une lettre ou un chiffre.
 */
const CLE_VALEUR =
  /(?<![\p{L}\p{N}_])(["']?)([\p{L}\p{N}_.-]{1,80})\1(?::|[^\S\n]*(?:=>|=(?!=)))[^\S\n]*(?:"([^"\n]{0,200})"|'([^'\n]{0,200})'|([\p{L}\p{N}][^\s,;}\])"'(&]{0,199}))/gu;
/** Une variable d'environnement sur sa ligne : « DB_PASSWORD=… », « export MYSQL_PWD=… » ; ses blancs, comme LIGNE_DE_TABLEAU. */
const LIGNE_ENV = /^(?:[^\S\n]{0,64}|[^\S\n\r\u2028\u2029]*)(?:export[^\S\n]+)?([A-Za-z_][A-Za-z0-9_]{0,80})=([^\s"'#]{3,200})[^\S\n]*$/gm;

const libelleDe = (cle: string) => LIBELLES_CLES.find(([r]) => r.test(cle))?.[1];
/**
 * Le répertoire courant d'un terminal (« PWD=/home/lea », « OLDPWD=~/projets », « process.env.PWD = "./src" ») : un chemin ou
 * une variable, jamais lu comme un mot de passe.
 */
const repertoireCourant = (cle: string, v: string) => /(?:^|\.)(?:OLD)?PWD$/.test(cle) && /^(?:[/~.$]|[A-Za-z]:[\\/])/.test(v);
const lueCommeLibelle = (libelle: string, valeur: string) => `\n${libelle} : ${valeur}\n`;

/**
 * 6. Une clé dont le nom finit par un mot de secret, lue comme son libellé suivi de sa valeur : « db_password: "…" » se lit
 * « mot de passe : … », « meetingPin: 482913 » « code pin : 482913 ». La valeur est citée (toute valeur), ou nue avec un
 * chiffre ; ou c'est une variable d'environnement sur sa ligne, avec toute valeur nue. Jamais une valeur vide ou masquée
 * (VALEUR_VIDE), de moins de trois signes, ni un appel (une valeur nue suivie d'une parenthèse).
 */
function clesLues(t: string): string {
  return t
    .replace(LIGNE_ENV, (m: string, cle: string, v: string) => {
      const l = libelleDe(cle);
      return l && !VALEUR_VIDE.test(v) && !repertoireCourant(cle, v) ? lueCommeLibelle(l, v) : m;
    })
    .replace(CLE_VALEUR, (m: string, _q: string, cle: string, citee: string | undefined, apostrophes: string | undefined, nue: string | undefined, i: number, s: string) => {
      const l = libelleDe(cle);
      const v = (citee ?? apostrophes ?? nue ?? "").trim();
      if (!l || v.length < 3 || VALEUR_VIDE.test(v) || repertoireCourant(cle, v)) return m;
      if (nue !== undefined && (!/\d/.test(v) || s[i + m.length] === "(")) return m;
      return lueCommeLibelle(l, v);
    });
}

/**
 * Les rendus d'un texte, chacun lu à part (lectures 1 à 6), chacun avec sa garde : un signe sans lequel il rend le texte tel
 * quel, cherché d'abord (mesure de performance du 12.12.2026). NFKC et INVISIBLES ne changent aucun signe ASCII ; chaque
 * échappement commence par « & », « \ » ou « % » ; une balise par « < », une entité par « & » (BALISE_OU_ENTITE) ; une ligne
 * de tableau a « | » ; un élément de liste suit un retour à la ligne ; chaque nom de LIBELLES_CLES contient « pass », « pwd »,
 * « mdp », « contrase », « pin » ou « otp ».
 */
const RENDUS: readonly (readonly [RegExp, (t: string) => string])[] = [
  [/[^\x00-\x7F]/, sansInvisibles],
  [/[&\\%]/, decoder],
  [/[<&]/, rendreHtml],
  [/\|/, cellules],
  [/\n/, valeursRejointes],
  [/pass|pwd|mdp|contrase|pin|otp/i, clesLues],
];
/**
 * Les rendus enchaînés, chacun sur le précédent : un texte qui mêle plusieurs écritures est lu aussi d'une traite. Mesuré le
 * 12.12.2026 sur le corpus du relevé : rien de plus refusé à tort. Quand aucun rendu ne change le texte, leur enchaînement non
 * plus : il n'est pas fait.
 */
const enchaines = (t: string) => clesLues(valeursRejointes(cellules(sansInvisibles(rendreHtml(decoder(t))))));

/**
 * La valeur d'une clé en est-elle une ? Au moins trois signes, ni vide ni masquée (VALEUR_VIDE) ; nue, avec un chiffre, et
 * suivie d'autre chose qu'une parenthèse (`apres`, le signe qui la suit).
 */
function valeurDeCle(v: string, nue: string | undefined, apres: string | undefined): boolean {
  if (v.length < 3 || VALEUR_VIDE.test(v)) return false;
  return nue === undefined || (/\d/.test(v) && apres !== "(");
}

/** Les guillemets typographiques, lus comme les droits par clesCitees : “ ” „ « » comme « " », ‘ ’ comme « ' ». */
const GUILLEMETS_TYPO = /[“”„«»‘’]/g;
const guillemetDroit = (g: string) => (g === "‘" || g === "’" ? "'" : '"');
/** Les mots de FORTS, chaque espace lue comme des blancs d'une même ligne. */
const MOTS_FORTS_CLE = FORTS.replace(/ /g, String.raw`[^\S\n]+`);
/**
 * Une clé citée qui finit par un mot de FORTS, suivie ou non de blancs, puis « : », « = » ou « => », et sa valeur, lue sans
 * être prise (comme CLE_VALEUR : citée, ou nue commençant par une lettre ou un chiffre). La clé prend, avant le mot, jusqu'à
 * 80 signes d'une même ligne autres que son guillemet, « / » et « \ » (« 🔑 Mot de passe », « • Mot de passe », « Gmail
 * (password) », « db_password »), et après lui des blancs et les signes « * ? : = . ) » (« Mot de passe* », « Mot de passe : »).
 * Le mot commence un mot. Le guillemet qui ouvre la clé suit autre chose qu'un « ? » et des blancs, retours à la ligne
 * compris : il ne regarde en arrière que les blancs qui le précèdent.
 */
const CLE_CITEE = new RegExp(
  String.raw`(["'])(?<!\?\s*["'])((?:(?!\1)[^\n/\\]){0,80}?(?<![\p{L}\p{N}])(${MOTS_FORTS_CLE}))(?:[*?:=.)]|[^\S\n]){0,20}\1[^\S\n]*(?:=>|=(?!=)|:)[^\S\n]*(?=(?:"([^"\n]{0,200})"|'([^'\n]{0,200})'|([\p{L}\p{N}][^\s,;}\])"'(&]{0,199})(\()?))`,
  "giu",
);
/** Ce qui annonce une clé citée : un guillemet, et l'un des signes que porte chaque mot de FORTS. */
const GARDES_CLES_CITEES = [/["'“”„«»‘’]/, /pass|pwd|mdp|contrase|pin|otp|code/i] as const;

/** L'un des signes que porte chaque nom de LIBELLES_CLES et chaque mot de FORTS : cherché avant toute autre lecture d'un nom. */
const GARDE_LIBELLE = GARDES_CLES_CITEES[1];
/** Un nom plus long n'est pas un libellé : la clé de CLE_VALEUR a 80 signes au plus, celle de CLE_CITEE à peine plus. */
const NOM_MAX = 200;
/**
 * Un nom qui finit par un mot de FORTS, comme la clé de CLE_CITEE : au plus 80 signes avant lui, autres que « / » et « \ » ;
 * le mot commence un mot ; après lui, des espaces et les signes « * ? : = . ) ». Le nom est déjà ramené (libelleLu).
 */
const FIN_FORTE = new RegExp(String.raw`^[^/\\]{0,80}?(?<![\p{L}\p{N}])(${FORTS})(?:[*?:=.)]| ){0,20}$`, "iu");

/** Un nom de clé comme celui de CLE_VALEUR : lettres, chiffres, « _ », « . » et « - » ; jamais un chemin (« /reset-password »). */
const NOM_DE_CLE = /^[\p{L}\p{N}_.-]{1,80}$/u;
/**
 * Le libellé lu d'un nom de champ d'une réponse (une clé, un « label », une colonne ; lectureReponse, commun/coupes.ts) :
 * celui de son nom de clé (LIBELLES_CLES, pour un nom écrit comme NOM_DE_CLE), ou le mot de FORTS par lequel il finit, en
 * minuscules (« Mot de passe », « 🔑 Mot de passe », « Gmail (password) », « Code PIN »). Le nom est ramené avant : formes
 * simples (NFKC), sans signes invisibles, apostrophes droites, blancs repliés. Sinon rien : « Password policy »,
 * « password_hash ».
 */
function libelleLu(nom: string): string | undefined {
  if (nom.length > NOM_MAX) return undefined;
  if (!GARDE_LIBELLE.test(nom) && (!/[^\x00-\x7F]/.test(nom) || !GARDE_LIBELLE.test(sansInvisibles(nom)))) return undefined;
  const l = NOM_DE_CLE.test(nom) ? libelleDe(nom) : undefined;
  if (l) return l;
  return FIN_FORTE.exec(ramene(nom))?.[1].toLowerCase();
}

/** Un nom ramené (libelleLu) : formes simples (NFKC), sans signes invisibles, apostrophes droites, blancs repliés. */
const ramene = (nom: string) => sansInvisibles(nom).replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim();
/** Un mot de FORTS seul : ni lettre ni chiffre avant ou après lui (« 🔑 Mot de passe : », « Password* », « Code PIN »). */
const FORT_SEUL = new RegExp(String.raw`^[^\p{L}\p{N}]*(?:${FORTS})[^\p{L}\p{N}]*$`, "iu");
/**
 * Le nom d'un libellé (libelleLu) est-il le mot de secret seul (FORT_SEUL), ou un nom de clé (NOM_DE_CLE, LIBELLES_CLES :
 * « db_password ») ? Sinon c'est une phrase : « Reset password », « Gmail (password) ».
 */
const libelleSeul = (nom: string) => (NOM_DE_CLE.test(nom) && libelleDe(nom) !== undefined) || FORT_SEUL.test(ramene(nom));

/**
 * 6 bis. Une clé citée qui finit par un mot de secret fort (CLE_CITEE), lue comme son libellé suivi de sa valeur, les
 * guillemets typographiques lus comme les droits : « "Mot de passe" : "…" » se lit « mot de passe : … » puis « "…" ». Le
 * libellé est celui du nom de la clé (LIBELLES_CLES), ou son mot de FORTS. Seuls la clé et son séparateur sont remplacés :
 * la valeur reste, et la recherche la lit encore. Les valeurs lues sont celles de clesLues (valeurDeCle, repertoireCourant).
 * Sans aucune clé lue, le texte est rendu tel quel : les guillemets seuls ne changent rien à la recherche (mesure du
 * 13.12.2026), et la lecture n'est pas faite.
 */
function clesCitees(t: string): string {
  let lues = 0;
  const c = t
    .replace(GUILLEMETS_TYPO, guillemetDroit)
    .replace(CLE_CITEE, (m: string, _q: string, cle: string, mot: string, citee: string | undefined, apostrophes: string | undefined, nue: string | undefined, appel: string | undefined) => {
      const v = (citee ?? apostrophes ?? nue ?? "").trim();
      if (!valeurDeCle(v, nue, appel) || repertoireCourant(cle, v)) return m;
      lues++;
      return lueCommeLibelle(libelleDe(cle) ?? mot.replace(/\s+/g, " ").toLowerCase(), v);
    });
  return lues ? c : t;
}

/** Les lignes d'un texte de plusieurs lignes ; aucune pour un texte d'une ligne, déjà lu comme une fin de texte. */
const parLignes = (t: string) => {
  const l = t.split(/\r?\n/);
  return l.length < 2 ? [] : l;
};

/** La fin d'une ligne de fiche : « : valeur » ou « = valeur », un seul mot après. */
const FIN_DE_FICHE = /[:=][^\S\n]*["«'“]?([^\s"»'”]+)[^\S\n]*$/;
/** La fin d'une ligne cherchée : assez pour un libellé et sa valeur, et un coût borné sur une ligne sans fin. */
const FIN_LUE = 200;
/** 7. Une ligne de fiche dont la valeur n'est ni vide, ni masquée, ni un nom de type (« password: string; »). */
function ligneDeFiche(l: string): boolean {
  const m = FIN_DE_FICHE.exec(l.slice(-FIN_LUE));
  return !!m && !VALEUR_VIDE.test(m[1].replace(/[.,;:!?…)\]]+$/, ""));
}
/** 8. Un identifiant puis un mot de passe sur la même ligne, à 80 signes au plus : « identifiant jdupont, mot de passe Soleil ». */
const PAIRE =
  /\b(?:identifiant|login|username|user[^\S\n]?name|utilisateur|user|e-?mail|courriel|compte|account|benutzer(?:name)?)\b[^\n]{0,80}?\b(?:mot[^\S\n]+de[^\S\n]+passe|mdp|password|passwort|pwd|passcode)\b/i;

/** Un mot de secret (MOT) dans une ligne, telle quelle ou sans ses marques d'emphase, comme secretDans les lit. */
const MOT_SEUL = new RegExp(MOT.source, "i");
const porteUnMot = (l: string) => MOT_SEUL.test(l.replace(/[’‘`]/g, "'")) || MOT_SEUL.test(l.replace(EMPHASE, "").replace(/[’‘]/g, "'"));

/**
 * Un « / » ou un « · » entre deux chiffres, un blanc autre qu'un retour à la ligne. Ni « / » entre deux lettres (une adresse
 * de page serait lue comme un jeton), ni « - » entre deux chiffres (déjà lu par la recherche des cartes).
 */
const SEPARATEURS = /(?<=[0-9])[/·](?=[0-9])|[^\S\n]|\p{Zs}/gu;

/**
 * Les autres lectures d'un texte, chacune à part : ses rendus (1 à 6) qui le changent, puis enchaînés ; ses clés citées
 * (6 bis), dans le texte reçu et dans le texte enchaîné. Puis, dans un texte de plusieurs lignes, tel quel ou rendu d'une
 * traite : chaque ligne de fiche (« Mot de passe : tournesol ») lue comme une ligne suivie d'une autre (7), jamais une ligne
 * qui finit par « est … » ; et chaque ligne qui porte un identifiant et un mot de passe, lue seule, comme une fin de texte (8).
 * Une ligne de fiche sans mot de secret n'est pas relue : lue seule, elle ne trouverait rien que le texte entier n'ait déjà
 * trouvé (le reste de la recherche ne dépend pas de la fin de la ligne). Une même lecture n'est faite qu'une fois.
 */
function* lectures(t: string): Generator<string> {
  const lus = new Set([t]);
  // 0. La lecture signe à signe des clés (lectureDesSignes, passerelle/src/classes.ts), jugée ici par toute la recherche :
  // chiffres d'une autre écriture en ASCII, marques et invisibles retirés. Puis la même, ses séparateurs relus comme une
  // espace (SEPARATEURS), ses retours à la ligne gardés : une ligne reste une ligne, comme pour les autres lectures. Sans
  // elles, un texte que la borne de la passerelle aurait arrêté ne serait lu que pour ses clés. Au-delà de la borne, il est
  // déjà un secret (trouveCle).
  const signes = t.length > LECTURE_MAX ? null : lectureDesSignes(t, BORNE_SECRETS);
  for (const v of signes === null ? [] : [signes, signes.replace(SEPARATEURS, " ")]) {
    if (!lus.has(v)) yield v;
    lus.add(v);
  }
  for (const [garde, rendre] of RENDUS) {
    if (!garde.test(t)) continue;
    const v = rendre(t);
    if (!lus.has(v)) yield v;
    lus.add(v);
  }
  const e = lus.size > 1 ? enchaines(t) : t;
  if (!lus.has(e)) yield e;
  lus.add(e);
  for (const v of new Set([t, e])) {
    if (!GARDES_CLES_CITEES.every((g) => g.test(v))) continue;
    const c = clesCitees(v);
    if (!lus.has(c)) yield c;
    lus.add(c);
  }
  const lignes = new Set([...parLignes(t), ...(e === t ? [] : parLignes(e))]);
  for (const l of lignes) if (ligneDeFiche(l) && porteUnMot(l)) yield l + LIGNE_SUIVANTE;
  for (const l of lignes) if (PAIRE.test(l)) yield l.trim();
}

/**
 * Un texte isolé d'une réponse lue (un titre, une description, un bloc ; lus par le relais, contientSecretLu ; W10, troisième
 * relecture du 11.12.2026) contient-il un secret ? Lu comme une ligne suivie d'une autre dans un texte plus
 * long, jamais comme la fin d'un message : un titre s'arrête toujours après son dernier mot. Le reste de la recherche ne
 * change pas (contientSecret).
 */
export function contientSecretEnLigne(brut: string): boolean {
  return chercher(brut + LIGNE_SUIVANTE);
}

/**
 * Un libellé fort, dans une chaîne d'une réponse qui finit par « : » ou « = » : un mot de secret, au plus 40 signes avant
 * (« Mot de passe du Wi-Fi : », « Code PIN = »).
 */
const LIBELLE_FORT =
  /(?:mot\s+de\s+passe|\bmdp\b|password|passwort|passcode|contrase[ñn]a|\bpin\b|\botp\b|code\s+(?:d['’]acc[eè]s|secret|de\s+connexion|wi-?fi|de\s+v[ée]rification|de\s+validation|de\s+confirmation|de\s+s[ée]curit[ée]|re[çc]u|sms))[^\n]{0,40}[:=]\s*$/i;

/**
 * Une réponse JSON lue par le relais (relais/src/borne.ts ; relevé du 11.12.2026, choix de Julien) contient-elle un secret ?
 * Chaque texte qu'elle donne à lire (lectureReponse, commun/coupes.ts : les textes riches joints, chaque ligne, chaque chaîne),
 * et chaque libellé fort joint à la chaîne qui le suit dans le même objet : lus comme une ligne d'un texte plus long
 * (contientSecretEnLigne), tels quels puis ramenés à leurs formes simples (NFKC). Et chaque paire d'un libellé de secret
 * (libelleLu) et de sa valeur (lectureReponse : une clé, un champ à « value », une colonne ou une ligne d'un tableau), lue
 * comme une clé (lueCommeLibelle), seulement si la valeur en est une (valeurDeCle, repertoireCourant, ADRESSE_DE_PAGE) ;
 * hors d'une clé, sous un libellé en phrase (libelleSeul), seulement une valeur avec un chiffre. La réponse entière, en texte,
 * est cherchée à part, par la borne.
 */
export function contientSecretLu(v: unknown): boolean {
  return secretLu(v, new DejaLus(), new Relus());
}

/**
 * Les chaînes lues en JSON dans une chaîne, au plus PROFONDEUR_CHAINES niveaux sous la valeur reçue. Au-delà, une chaîne qui
 * se lit encore en JSON compte comme un secret : une branche non lue ne passe jamais sans recherche (comme PROFONDEUR_REPONSE,
 * commun/coupes.ts).
 */
const PROFONDEUR_CHAINES = 4;
/**
 * Les signes lus en JSON au plus, pendant une recherche, par signe des textes de la valeur reçue (secretLu, niveau 0) : une
 * lecture entière à chaque niveau, la valeur reçue comprise. Une chaîne n'est lue en JSON qu'une fois par recherche, et une
 * chaîne glissée dans une autre est plus courte qu'elle : des chaînes glissées les unes dans les autres, sans texte riche,
 * tiennent toujours dans ce compte. Un même signe lu par plusieurs textes à chaque niveau (un texte riche joint, sa ligne, son
 * morceau) peut le dépasser : au-delà, la chaîne compte comme un secret. Le coût de la recherche reste ainsi proportionnel à
 * la longueur reçue.
 */
const RELUS_PAR_SIGNE = PROFONDEUR_CHAINES + 1;

/**
 * Les chaînes déjà lues en JSON, ou en tableau (tableauCsv), pendant une même recherche, et les signes qu'il reste à lire ainsi
 * (RELUS_PAR_SIGNE). Une chaîne lue des deux façons n'est comptée qu'une fois.
 */
class Relus {
  private readonly lues = new Set<string>();
  private readonly luesEnTableau = new Set<string>();
  private reste = 0;
  /** Les textes de la valeur reçue : `n` signes, qui ouvrent RELUS_PAR_SIGNE fois autant de lecture. */
  ouvrir(n: number): void {
    this.reste += RELUS_PAR_SIGNE * n;
  }
  /** `t` est-il à lire en JSON, ou en tableau avec `enTableau` (pas encore lu ainsi) ? `null` : le compte est dépassé. */
  prendre(t: string, enTableau = false): boolean | null {
    const lues = enTableau ? this.luesEnTableau : this.lues;
    if (lues.has(t)) return false;
    if (!enTableau || !this.lues.has(t)) {
      if (t.length > this.reste) return null;
      this.reste -= t.length;
    }
    lues.add(t);
    return true;
  }
}

/**
 * Le tableau d'un texte qui ne se lit pas en JSON (tableauCsv), compté comme jsonDans (Relus) ; RELUS_DEPASSE : le compte est
 * dépassé ; sinon rien.
 */
function tableauDans(t: string, relus: Relus): string[][] | typeof RELUS_DEPASSE | undefined {
  const csv = tableauCsv(t);
  if (csv === undefined) return undefined;
  const aLire = relus.prendre(t, true);
  return aLire === null ? RELUS_DEPASSE : aLire ? csv : undefined;
}

/**
 * Une adresse de page, avec « http:// » ou « https:// » et sans identifiants avant son hôte (« user:pass@ »), ou sans eux,
 * un domaine puis « / » (comme ADRESSE) : jamais jugée comme la valeur d'un libellé (une colonne « Pin » d'épingles).
 */
const ADRESSE_DE_PAGE = /^(?:https?:\/\/[^\s/?#@]+(?:[/?#]\S*)?|(?:[\w-]{1,63}\.){1,20}[a-z]{2,63}\/\S*)$/i;

/** L'erreur de lectureReponse sur une valeur plus profonde que PROFONDEUR_REPONSE (commun/coupes.ts). */
const TROP_PROFONDE = "incertain : réponse trop profonde";

/**
 * contientSecretLu, dans une recherche qui en fait plusieurs (DejaLus, Relus). Chaque texte lu qui contient du JSON (jsonDans),
 * ou sinon des cellules (tableauDans), le fait lire aussi comme une valeur, un niveau plus bas : une réponse glissée en chaîne
 * dans une autre, à plusieurs niveaux, est lue comme la première (PROFONDEUR_CHAINES). Une valeur glissée (`glissee` : sous la
 * valeur reçue, ou tirée d'un texte par trancheJson) plus profonde que PROFONDEUR_REPONSE compte comme un secret.
 */
function secretLu(v: unknown, deja: DejaLus, relus: Relus, niveau = 0, glissee = niveau > 0): boolean {
  let lecture: ReturnType<typeof lectureReponse>;
  try {
    lecture = lectureReponse(v, libelleLu);
  } catch (x) {
    if (glissee && x instanceof Error && x.message === TROP_PROFONDE) return true;
    throw x;
  }
  const { textes, libelles, paires = [] } = lecture;
  const lus = new Set(textes);
  for (const [libelle, valeur] of libelles) if (LIBELLE_FORT.test(libelle)) lus.add(`${libelle}\n${valeur}`);
  if (niveau === 0) {
    // Le compte des relectures s'ouvre sur les textes et les libellés seuls ; les paires n'y ajoutent rien.
    let n = 0;
    for (const t of lus) n += t.length;
    relus.ouvrir(n);
  }
  for (const [l, nom, valeur, cle] of paires) {
    const val = valeur.trim();
    // Un libellé en phrase, hors d'une clé (une cellule, un nom de champ) : sa valeur est jugée comme une valeur nue.
    const nue = cle || libelleSeul(nom) ? undefined : val;
    if (valeurDeCle(val, nue, undefined) && !ADRESSE_DE_PAGE.test(val) && !repertoireCourant(nom, val)) lus.add(lueCommeLibelle(l, val));
  }
  for (const t of lus) {
    if (chercher(t + LIGNE_SUIVANTE, deja)) return true;
    const simple = enForme(t, "NFKC");
    if (simple !== t && chercher(simple + LIGNE_SUIVANTE, deja)) return true;
    const json = jsonDans(t, relus);
    if (json === RELUS_DEPASSE) return true;
    const aRelire = json === undefined ? tableauDans(t, relus) : json.valeur;
    if (aRelire === RELUS_DEPASSE) return true;
    if (aRelire === undefined) continue;
    if (niveau >= PROFONDEUR_CHAINES || secretLu(aRelire, deja, relus, niveau + 1)) return true;
  }
  return false;
}

/**
 * Une réponse lue par le relais (relais/src/borne.ts) contient-elle un secret ? Son texte entier, tel quel, puis ramené à ses
 * formes simples (NFKC) s'il en change ; puis chacune des valeurs JSON qu'elle donne à lire (contientSecretLu), et le JSON
 * glissé dans son texte quand il ne se lit pas lui-même en JSON (jsonDans) ; puis, s'il ne se lit pas lui-même en JSON, son
 * texte en cellules entre guillemets lu comme un tableau (tableauCsv). Une seule recherche : un texte déjà lu par l'une de ces lectures n'est pas relu par une autre
 * (DejaLus).
 */
export function secretDansReponse(texte: string, valeurs: readonly unknown[]): boolean {
  const deja = new DejaLus();
  if (chercher(texte, deja)) return true;
  const simple = enForme(texte, "NFKC");
  if (simple !== texte && chercher(simple, deja)) return true;
  const relus = new Relus();
  if (valeurs.some((v) => v !== undefined && secretLu(v, deja, relus))) return true;
  const json = jsonDans(texte);
  if (json !== undefined && json !== RELUS_DEPASSE && json.tranche && secretLu(json.valeur, deja, relus, 0, true)) return true;
  if (json !== undefined && json !== RELUS_DEPASSE && !json.tranche) return false;
  const csv = tableauCsv(texte);
  return csv !== undefined && secretLu(csv, deja, relus);
}

/** Le message tel qu'il sera gardé et lu : en entier, ou remplacé s'il contient un secret. */
export function sansSecret(t: string, langue = "fr"): { texte: string; retire: boolean } {
  return contientSecret(t) ? { texte: RETIRE[langue] ?? RETIRE.fr, retire: true } : { texte: t, retire: false };
}
