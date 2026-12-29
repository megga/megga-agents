// Le classement des données (docs/clone-agent/12-confidentialite.md, « Les trois classes »).
//
// A : sensible (santé, comptes, identité officielle, juridique, secrets) : jamais à l'extérieur, même pseudonymisée.
// B : personnelle : à l'extérieur seulement pseudonymisée.
// C : neutre.
//
// Prototype : des règles (formats et vocabulaire). En production, un détecteur d'entités ouvert s'y ajoute, servi
// par les modèles maison. Dans le doute, la classe la plus haute.

import { enForme } from "../../commun/formes-unicode";
import type { Classe } from "../../commun/modele";
import { type GenreAssure, numerosAssures } from "./assures";

/** Ce qui fait passer un texte en classe A, avec le nom de la raison (sans la valeur, pour le journal). */
interface Detecteur {
  raison: string;
  /**
   * Dans les lectures d'un texte (`lectures`). `cellules` : le texte et sa lecture signe à signe, sans la dernière. Les fins de ligne
   * et les tabulations y sont encore, et deux cellules d'un tableau ne font pas un numéro.
   */
  trouve(ls: readonly string[], cellules: readonly string[]): boolean;
}
/** Un détecteur qui juge chaque lecture pour elle-même. */
const chacune = (f: (t: string) => boolean) => (ls: readonly string[]) => ls.some(f);
/** Dans l'une des lectures d'un texte ? La dernière va avec `signes`, la lecture signe à signe dont elle vient, où les séparateurs sont encore. */
const dansLues = (f: (t: string, signes?: string) => boolean, ls: readonly string[], cellules: readonly string[]) =>
  ls.some((l, i) => f(l, i === ls.length - 1 ? cellules[cellules.length - 1] : undefined));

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

/** Les suites de groupes qui partent du début d'un passage, chacune avec sa longueur dans le texte : pour un motif essayé à chaque début. */
function debuts(brut: string): [suite: string, longueur: number][] {
  let s = "";
  return [...brut.matchAll(/[A-Za-z0-9]+/g)].map((g) => [(s += g[0]), g.index + g[0].length]);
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

/** Ce qui sépare deux lignes, ou deux cellules d'un tableau. */
const ENTRE_CELLULES = /[\t\n\v\f\r\u2028\u2029]+/;
/** Combien de signes se lisent de part et d'autre d'un passage pour dire s'il est seul (seulDans). */
const AUTOUR = 200;
/**
 * Ce qui entoure un passage, coupé à chaque guillemet, du plus proche au plus loin. Un signe échappé d'un JSON (« \\u00e9 », même coupé par
 * la fin) devient des blancs : ses chiffres n'en sont pas.
 */
function autour(t: string, debut: number, fin: number): [avant: string[], apres: string[]] {
  const lire = (x: string) => x.replace(/\\+u[0-9a-f]{0,4}/gi, (e) => " ".repeat(e.length));
  // Quelques signes de plus devant : un signe échappé que la coupe entame s'y reconnaît encore.
  const avant = lire(t.slice(Math.max(0, debut - AUTOUR - 8), debut)).slice(-AUTOUR);
  return [avant.split('"').reverse(), lire(t.slice(fin, fin + AUTOUR)).split('"')];
}
/** Les groupes de chiffres au bout d'une cellule, ou à son début : trente signes suffisent à une carte. */
const groupesA = (bout: string, place: 0 | -1) => bout.split(/[^0-9 .]/).at(place)!.split(/[ .]+/).filter(Boolean);
/**
 * Une carte dans un texte dont le sas a ôté les échappements (`lisible` : le résultat d'un outil, en JSON). Ses lignes et ses
 * cellules se suivent sans faire un seul numéro : un téléphone et le code postal dessous, ou une colonne d'années, passeraient
 * pour une carte une fois sur dix (la clé de Luhn). Une carte s'y lit donc dans une cellule, ou coupée une fois, avec sa forme ou après
 * ses premiers chiffres.
 */
function carteEnCellules(t: string): boolean {
  let [avant, fins, place] = ["", "", 0];
  for (const brute of t.split(ENTRE_CELLULES)) {
    const debut = t.indexOf(brute, place);
    place = debut + brute.length;
    if (!brute.trim()) continue;
    // Des chiffres dans une autre cellule du même texte, ou de la même chaîne d'un JSON : c'est un tableau.
    const tableau = () => autour(t, debut, debut + brute.length).some(([proche]) => /\p{Nd}/u.test(proche));
    const lues = /\p{Nd}/u.test(brute) ? lire(brute) : { toutes: [""], cellules: [""] };
    // Les deux lectures reçoivent les mêmes premiers chiffres, sans blancs répétés, et chacune perd ses propres blancs de tête.
    const premiers = premiersChiffres(fins).replace(BLANCS, genreDeBlanc);
    // Seule dans son texte, une cellule se lit aussi sans eux : ils viennent de trop loin.
    const avec = (l: string, signes?: string) =>
      carteDans(premiers + l.trimStart(), signes && premiers + signes.trimStart(), tableau) || (premiers !== "" && !tableau() && carteDans(l.trimStart(), signes?.trimStart()));
    if (lues === null || dansLues(avec, lues.toutes, lues.cellules)) return true;
    const cellule = lues.toutes.at(-1)!.trim();
    const [a, b] = [groupesA(avant.slice(-30), -1), groupesA(cellule.slice(0, 30), 0)];
    for (let i = 0; i < a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        const s = [...a.slice(i), ...b.slice(0, j)];
        if (formeCarte(s) && luhn(s.join("")) && a.slice(0, i + 1).some((_, k) => deReseau([...a.slice(k), ...b.slice(0, j)].join("")))) return true;
      }
    avant = cellule;
    // Une carte a pu être coupée deux fois dans ses premiers chiffres : le bout des dernières cellules.
    fins = `${fins}${cellule.slice(-29)}\n`.slice(-30);
  }
  return false;
}

/**
 * Le format d'un IBAN dans chaque pays, après ses deux lettres et sa clé : n des chiffres, a des lettres, c les deux, et leur nombre.
 * D'abord le registre (ISO 13616), puis ses anciens formats, que de vieux documents gardent, puis les pays qui emploient la même
 * écriture sans y être inscrits (le Burkina Faso en a deux).
 */
const FORMATS_IBAN = new Map<string, RegExp[]>();
for (const format of (
  "AD n8c12,AE n19,AL n8c16,AT n16,AZ a4c20,BA n16,BE n12,BG a4n6c8,BH a4c14,BI n23,BR n23a1c1,BY c4n4c16,CH n5c12,CR n18,CY n8c16," +
  "CZ n20,DE n18,DJ n23,DK n14,DO c4n20,EE n16,EG n25,ES n20,FI n14,FK a2n12,FO n14,FR n10c11n2,GB a4n14,GE a2n16,GI a4c15,GL n14," +
  "GR n7c16,GT c24,HN a4n20,HR n17,HU n24,IE a4n14,IL n19,IQ a4n15,IS n22,IT a1n10c12,JO a4n4c18,KW a4c22,KZ n3c13,LB n4c20,LC a4c24," +
  "LI n5c12,LT n16,LU n3c13,LV a4c13,LY n21,MC n10c11n2,MD c20,ME n18,MK n3c10n2,MN n16,MR n23,MT a4n5c18,MU a4n19a3,NI a4n20,NL a4n10," +
  "NO n11,OM n3c16,PK a4c16,PL n24,PS a4c21,PT n21,QA a4c21,RO a4c16,RS n18,RU n14c15,SA n2c18,SC a4n20a3,SD n14,SE n20,SI n15,SK n20," +
  "SM a1n10c12,SO n19,ST n21,SV a4n20,TL n19,TN n20,TR n6c16,UA n6c19,VA n18,VG a4n16,XK n16,YE a4n4c18," +
  "BI n12,CR n17,EG n23,NI a4n24," +
  "AO n21,BF c2n22,BF c2n21,BJ c2n22,CF n23,CG n23,CI c2n22,CM n23,CV n21,DZ n22,GA n23,GQ n23,GW c2n19,IR n22,KM n23,MA n24,MG n23," +
  "ML c2n22,MZ n21,NE c2n22,SN c2n22,TD n23,TG c2n22"
).split(",")) {
  const [pays, compte] = format.split(" ");
  const signes: Record<string, string> = { n: "[0-9]", a: "[A-Z]", c: "[A-Z0-9]" };
  const corps = compte.replace(/([nac])([0-9]+)/g, (_, genre: string, nombre: string) => `${signes[genre]}{${nombre}}`);
  FORMATS_IBAN.set(pays, [...(FORMATS_IBAN.get(pays) ?? []), new RegExp(`^${pays}[0-9]{2}${corps}`)]);
}
/** Ce qui, au début d'une suite de signes en majuscules, a le format exact d'un IBAN de son pays. */
const auFormat = (s: string): string[] => (FORMATS_IBAN.get(s.slice(0, 2)) ?? []).flatMap((f) => f.exec(s)?.[0] ?? []);

/** Les pays hors du registre : plusieurs écritures y ont cours, et `ibanValide` leur demande la forme générale, pas leur ligne de la table. */
const HORS_REGISTRE = /^(?:AO|BJ|CG|CI|CM|CV|DZ|GA|GQ|GW|IR|KM|MA|MG|ML|MZ|NE|SN|TD|TG)/;
/**
 * IBAN : forme et clé de contrôle (mod 97). Une référence (« FR26-1028-2952 ») ou un UUID en a parfois la forme et la clé : un pays du
 * registre, ou un code écrit de A à F, ne compte que dans un de ses formats exacts. Les autres gardent la forme générale.
 */
function ibanValide(brut: string): boolean {
  const s = sansEspaces(brut).toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) || ((/^[A-F]{2}/.test(s) || (FORMATS_IBAN.has(s.slice(0, 2)) && !HORS_REGISTRE.test(s))) && !auFormat(s).includes(s))) return false;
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

/** Un concept de santé ou de droit, décliné dans les quatre langues des clients (et l'espagnol, quand il y est). */
interface ConceptA {
  concept: string;
  /**
   * Ce qui ne doit pas précéder le mot (une adresse, un cyclone), et ce par quoi il ne doit pas commencer (« bipolar
   * transistor »), quelle que soit la langue qui le trouve : les quatre langues d'un concept forment un seul motif.
   */
  avant?: string;
  sauf?: string;
  fr: string;
  en: string;
  de: string;
  it: string;
  es?: string;
  /**
   * Les tournures qui tiennent à un prénom ou un nom (« Paul gagne 7000 CHF », « le salaire de Marie »). Le motif entoure
   * chaque nom d'un groupe, son seul groupe ; `estUnNom` décide ensuite, sur sa majuscule.
   */
  noms?: string;
  /** Les mots à majuscule qui, dans ce concept seulement, ne sont personne (une ville qui vote, un service qu'on paie). */
  pasUnNom?: RegExp;
  /** Un nom tout en capitales demande une civilité, un prénom ou « salaire de » devant lui : « BONUS DE VENTE » est un titre. */
  capitalesNommees?: true;
}

/** Un âge de moins de 18 ans, ou une suite d'âges (« 6 et 9 »), en chiffres ou en lettres ; jamais un intervalle (« 3 à 6 »). */
const age = (mots: string, et: string, suite = "{0,4}") => {
  const un = String.raw`(?:1[0-7]|[1-9]|${mots})(?!\w)`;
  return String.raw`(?:${un}(?:(?:,| ${et}|, ${et}) ${un})${suite})`;
};
const NOMBRES = {
  fr: "un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix-sept",
  en: "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen",
  de: "zwei|drei|vier|fue?nf|sechs|sieben|acht|neun|zehn|elf|zwoe?lf|dreizehn|vierzehn|fue?nfzehn|sechzehn|siebzehn",
  it: "due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|tredici|quattordici|quindici|sedici|diciassette",
} as const;
const AGE = { fr: age(NOMBRES.fr, "et"), en: age(NOMBRES.en, "and"), de: age(NOMBRES.de, "und"), it: age(NOMBRES.it, "e") } as const;
/** Au moins deux âges : « our children (4 and 6) », quand « our children (4) » compte aussi les nœuds d'un arbre. */
const AGES = { fr: age(NOMBRES.fr, "et", "{1,4}"), en: age(NOMBRES.en, "and", "{1,4}"), de: age(NOMBRES.de, "und", "{1,4}"), it: age(NOMBRES.it, "e", "{1,4}") } as const;
/** L'âge d'un bébé, en mois. */
const MOIS = String.raw`(?:3[0-6]|[12]\d|[1-9])`;

/** Un mot qui peut être un prénom ou un nom, sans article devant (« Paul gagne », jamais « le projet gagne »). */
const NOM = String.raw`(?<!\b(?:les?|la|une?|the|an?|der|die|das|den|dem|il|lo|i|gli) )(\w{2,21})`;
/** Un nom se reconnaît à sa majuscule ; ces mots en prennent une en tête de phrase, ou ne sont pas des personnes. */
const PAS_UN_NOM = /^(?:Les?|La|Une?|Ce|Cet|Cette|Ces|Cela|Ca|Tout|Tous|Toute|Rien|Qui|Que|Quel|Quelle|On|Il|Elle|The|This|That|These|Those|It|There|Here|What|Who|Which|One|Congress|Parliament|Senate|Der|Die|Das|Es|Dies|Diese|Dieser|Dieses|Was|Wer|Hier|Da|Alles|Lo|Gli|Questo|Questa|Quello|Quella|Tutto|Che|Chi|Base|Depart|Rent|Invoice|Client|Kunde|Cliente|Loyer|Facture|Abonnement|Subscription|Miete|Affitto|Mars|Marche|Marché|Market|Markt|Mercato|Projet|Project|Projekt|Progetto)$/;
/** Des villes, dont on dit qu'elles votent ou penchent (« Lausanne est de gauche »). Jamais une ville qui est aussi un prénom (Milan). */
const VILLES = /^(?:Lausanne|Gen[eè]ve|Geneva|Genf|Ginevra|Zurich|Zue?rich|Bern|Berne|Bale|Basel|Fribourg|Neuchatel|Nyon|Montreux|Vevey|Lugano|Paris|Lyon|Marseille|Bordeaux|Toulouse|Lille|Bruxelles|Brussels|Berlin|London|Londres|Rome)$/;
/** Des services et des sociétés qu'on paie ou qui paient (« Netflix est payé 1500 euros »). */
const SERVICES = /^(?:Amazon|Apple|Google|Microsoft|Netflix|Spotify|Stripe|Paypal|Twint|Swisscom|Sunrise|Orange|Facebook|Instagram|Linkedin|Youtube|Airbnb|Booking|Uber|Shopify)$/;
/** Devant un nom de famille : une civilité ou un prénom (« M. Berlin », « Marie Paris », « Paul DUPONT »). */
const NOMME_AVANT = /(?:\b(?:M|Mr|Mme|Mlle|Mrs|Ms|Dr|Herr|Frau|Sig|Signora?)\.?|(?:^|[^\wÀ-ÿ])[A-ZÀ-Ý][a-zà-ÿ-]+) $/;
const SALAIRE_DE = /(?:alaire|ehalt|ohn|tipendio) (?:de|di|von) $/;
/**
 * Un nom a sa majuscule ; tout en capitales (« MARIE »), il a quatre lettres au moins : plus court, c'est un sigle. `avant` :
 * ce qui le précède, où une civilité ou un prénom l'emporte sur les listes d'un concept.
 */
const estUnNom = (v: string, avant: string, c: Pick<ConceptA, "pasUnNom" | "capitalesNommees">) => {
  const capitales = /^[A-Z]{4,}$/.test(v);
  const n = capitales ? v[0] + v.slice(1).toLowerCase() : v;
  if (!/^[A-Z][a-z]/.test(n) || PAS_UN_NOM.test(n)) return false;
  if (NOMME_AVANT.test(avant)) return true;
  return !c.pasUnNom?.test(n) && !(capitales && c.capitalesNommees && !SALAIRE_DE.test(avant));
};
const MOT = String.raw`[a-zà-ÿ][\wà-ÿ-]{0,30}`;
/** De qui on parle : un pronom, un proche (« ma femme », « mein Chef »). Un nom se lit à part (`noms`). Sans l'un des trois, la phrase parle d'une chose. */
const QUI = {
  fr: String.raw`(?:je|tu|il|elle|on|nous|vous|ils|elles|(?:mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?) ${MOT})`,
  en: String.raw`(?:i|you|he|she|we|they|(?:my|your|his|her|our|their) ${MOT})`,
  de: String.raw`(?:ich|du|er|sie|wir|ihr|(?:mein|dein|sein|ihr|unser|euer)e? ${MOT})`,
  it: String.raw`(?:io|tu|lui|lei|noi|voi|loro|(?:mi[oa]|tu[oa]|su[oa]|nostr[oa]|vostr[oa]|miei|mie|tuoi|tue|suoi|sue|loro) ${MOT})`,
} as const;
/** « Quelqu'un est », avec un adverbe facultatif. En italien, le sujet se tait souvent : « È lesbica », en tête de phrase. */
const EST = {
  fr: String.raw`(?:${QUI.fr} (?:ne |n')?(?:suis|es|est|sommes|[êe]tes|sont|[ée]tais|[ée]tait|[ée]taient|deviens|devient)|(?:suis|est|sont|sommes) devenue?s?) (?:pas |plus )?(?:(?:tr[èe]s|une?|plut[ôo]t|aussi|ouvertement|devenue?s?) )?`,
  en: String.raw`(?:(?:i'm|we're|you're|he's|she's|they're)|${QUI.en} (?:am|is|are|was|were|became|came out as)) (?:(?:an?|very|not|also|openly) )?`,
  de: String.raw`${QUI.de} (?:bin|bist|ist|sind|seid|war|waren|wurde|wurden) (?:nicht )?(?:(?:sehr|streng|offen|auch|glae?ubige?r?|praktizierende?r?|eine?) ){0,2}`,
  it: String.raw`(?:(?:${QUI.it} )?(?:non )?(?:sono|siamo|siete)|${QUI.it} (?:non )?(?:è|e'|e|era|erano|sei)|(?<=(?:^|[.!?:;,(]) ?)(?:è|e'|e|era)|diventat[oaie]) (?:(?:una?|molto|anche|apertamente) )?`,
} as const;
/** La suite d'un nom : « (Paul) est très », « (Marie) is a ». Le motif d'un concept lit le nom une fois, puis ses suites. */
const EST_APRES_NOM = {
  fr: String.raw` (?:est|[ée]tait) (?:(?:tr[èe]s|une?|plut[ôo]t|aussi|ouvertement) )?`,
  en: String.raw` (?:is|was) (?:(?:an?|very|also|openly) )?`,
  de: String.raw` (?:ist|war) (?:(?:sehr|streng|offen|auch|eine?) )?`,
  it: String.raw` (?:è|e'|e|era) (?:(?:una?|molto|anche|apertamente) )?`,
} as const;

/**
 * D'une étiquette à sa valeur, comme dans une fiche ou la réponse d'une application : « salaire: 7000 », « "salaire":7000 »,
 * « \\"syndicat\\": \\"Unia\\" » (un JSON dans un autre).
 */
const DP = String.raw`\\{0,3}["']? ?[:=] ?\[?\\{0,3}["']?`;
/** Une personne désignée par ce qu'elle est pour nous (« le client est juif »), quand « la cohorte est catholique » ne dit rien de personne. */
const DESIGNEE = {
  fr: String.raw`(?:l[ea]|l'|une?|cet(?:te)?|ce) ?(?:(?:nouve(?:au|lle|l)|ancien(?:ne)?|jeune|future?) )?(?:client|patron|chef|voisin|candidat|patient|assistant|employ[ée]|associ[ée]|avocat|directeur|directrice|coll[èe]gue|locataire|propri[ée]taire|stagiaire|[ée]l[èe]ve)(?:n?e|fe)? (?:est|[ée]tait) (?:(?:tr[èe]s|une?|plut[ôo]t|aussi|ouvertement) )?`,
  en: String.raw`(?:the|an?|this|that) (?:(?:new|former|old|young|future) )?(?:client|customer|boss|manager|neighbou?r|candidate|patient|assistant|employee|partner|lawyer|director|colleague|coworker|tenant|landlord|landlady|intern|student) (?:is|was) (?:(?:an?|very|also|openly) )?`,
  de: String.raw`(?:der|die|ein|eine|diese[rn]?) (?:(?:neue|ehemalige|junge|kue?nftige)r? )?(?:kunde|chef|nachbar|kandidat|patient|assistent|mitarbeiter|partner|anwalt|anwae?lt|direktor|kollege|kolleg|mieter|vermieter|praktikant|schue?ler|kund)(?:in)? (?:ist|war) (?:(?:sehr|streng|offen|auch|eine?) )?`,
  it: String.raw`(?:il|la|l'|lo|una?|un'|quest[oa]) ?(?:(?:nuov[oa]|ex|vecchi[oa]|giovane) )?(?:client|cap|vicin|candidat|pazient|assistent|dipendent|soci|avvocat|direttor|direttric|collega|inquilin|proprietari|stagista|student)[oaei]? (?:è|e'|e|era) (?:(?:una?|molto|anche|apertamente) )?`,
} as const;

const DEVISE = String.raw`(?:€|£|\$|euros?|eur|chf|francs?|franken|franchi|fr\.?|usd|dollars|gbp|pounds)`;
/** Une somme : « 8500 », « 8 500 », « 8'500 », « 8.500 », « 8,5k » ; pas une teneur (« Gehalt von 5000 mg »), des points ou des vues. */
const SOMME = String.raw`(?:(?:\d{1,3}(?:[ '.,]\d{3})+|\d{4,6})(?!\d)|\d{1,3}(?:[.,]\d)? ?k(?!\w))(?! ?(?:mg|ml|kg|g|km|punkte|points?|punti|vues|views)(?!\w))`;
/** Ce qui fait d'une somme un gain : une devise, « brut », un mois ou un an. */
const PERIODE = String.raw`(?:par|\/|chaque|an?|per|each|every|im|pro|al|all'|x) ?(?:mois|an|mo|month|year|annum|monat|jahr|mese|anno)`;
const GAIN = String.raw`(?:${DEVISE} ?)?${SOMME}(?: ?${DEVISE})?(?: ?(?:bruts?|nets?|brutto|netto|gross|nett[oi]|lord[oi]))?(?: ?${PERIODE}| ?(?:mensili|annui|mensuels?|annuels?))?`;
/**
 * Ce qu'on gagne avec un produit (« 2000 euros sur les licences », « 1500 a month in ad revenue ») n'est pas une paie ; un
 * nombre suivi d'autre chose qu'une devise ou une période (« 12000 lecteurs ») n'est pas une somme.
 */
const gain = (produit: string, suite: string) =>
  String.raw`(?!(?:${DEVISE} ?)?${SOMME}(?: ?${DEVISE})?(?: ?${PERIODE})? (?:${produit})(?!\w))${GAIN}(?!\w)(?=(?<=(?:${DEVISE}|k|${PERIODE}|bruts?|nets?|brutto|netto|gross|mensuels?|annuels?|mensili|annui))|(?<=(?:€|£|\$) ?[\d '.,]{4,9})| ?(?:[.,!?;:)]|$)| (?:${suite})(?!\w))`;
/** Une somme réglée par un client est une facture payée, pas une paie. */
const PAR_UN_CLIENT = {
  fr: "par (?:le|la|les|l'|une?|des|mon|ma|mes|notre|nos|votre|vos|son|sa|ses|leurs?) ?(?:client(?:e?s?|[èe]le)|acheteu(?:rs?|ses?)|locataires?|assurances?|assureurs?|fournisseurs?)",
  en: "by (?:the|an?|my|our|your|his|her|their) (?:clients?|customers?|buyers?|tenants?|insurers?|insurance|suppliers?)",
  de: "(?:vom|von (?:der|den|einem|einer|meinem|meiner|unserem|unserer)) (?:kund(?:e|en|in|innen)|mieter(?:in|n)?|versicherung|lieferant(?:en|in)?)",
} as const;
/** Ce qui gagne de l'argent sans être une personne (« notre agence gagne 12 000 euros par mois »). */
const PAS_UNE_PERSONNE = {
  fr: String.raw`(?<!\b(?:agence|soci[ée]t[ée]|entreprise|bo[îi]te|boutique|magasin|start-?up|filiale|[ée]quipe|association|fondation|marque|site|appli|application|produit|projet|cabinet|restaurant|plateforme|offre|studio|commerce|activit[ée])s?)`,
  en: String.raw`(?<!\b(?:agency|agencies|company|companies|firm|store|shop|start-?up|business|businesses|team|brand|site|website|app|product|project|subsidiary|studio|restaurant|platform|charity)s?)`,
  de: String.raw`(?<!\b(?:agentur(?:en)?|firma|firmen|unternehmen|geschae?ft|laden|filialen?|teams?|marken?|seiten?|website|apps?|produkte?|projekte?|vereine?|studios?|restaurants?))`,
  it: String.raw`(?<!\b(?:agenzi[ae]|aziend[ae]|societ[àa]|ditt[ae]|negozi[oi]?|filial[ei]|squadr[ae]|marchi[oi]?|sit[oi]|app|prodott[oi]|progett[oi]|studi[oi]?|ristorant[ei]|start-?up|piattaform[ae]) )`,
} as const;
const GAIN_FR = gain(`sur|avec|en|gr[âa]ce|de|${PAR_UN_CLIENT.fr}`, "et|mais|depuis|donc|pour|chez|comme");
const GAIN_EN = gain(`on|in|from|with|${PAR_UN_CLIENT.en}`, "and|but|since|so|at|as");
const GAIN_DE = gain(`mit|an|durch|${PAR_UN_CLIENT.de}`, "und|aber|seit|bei|als");
/** Payé pour une prestation (« 1500 euros pour la journée », « $5000 for the logo ») : un prix. « Pour un 80 % » reste une paie. */
const PRESTATION = {
  fr: String.raw`(?! pour (?:la |les? |l'|une? |ce |cette |ces |son |sa |ses )(?:journ[ée]e|affiches?|projet|mission|mandat|logos?|site|formation|prestation|shooting|s[ée]ance|photos?|reportage|visuels?|vid[ée]os?|maquettes?|chantier|travaux|livraison)(?!\w))`,
  en: String.raw`(?! for (?:the|an?|this|that|these|your|our|my|his|her|their) (?:logos?|projects?|gig|website|site|designs?|articles?|photos?|shoot|videos?|session|event|delivery|artwork)(?!\w))`,
} as const;
/** Ce qu'on reçoit sans que ce soit une paie : un loyer, un chiffre d'affaires, le paiement d'un client. */
const PAS_UNE_RECETTE = String.raw`(?!(?: ?${PERIODE})? (?:vom kunden|miete|mieteinnahmen|umsatz|${PAR_UN_CLIENT.de})(?!\w))`;
/** Devant « fille : 8 ans », un article en vente ou sa taille. */
const PAS_UN_ARTICLE = String.raw`(?<!\b(?:robes?|lingerie|gar[çc]ons? ou|v[ée]los?|pantalons?|manteaux?|chaussures?|v[êe]tements?|tailles?|livres?|jouets?|jeux?|jeu|t-shirts?|pulls?|vestes?|jupes?|maillots?|pyjamas?|costumes?|d[ée]guisements?|lits?|menus?|tarifs?|rayons?|collections?|mode|gr(?:oe|ö|o)sse|size|kleid|taglia) (?:pour |de |fue?r |da )?)`;
/** Les mois et les occasions : « paie de novembre », « bonus de bienvenue » ne sont à personne ; « Gehalt von August Meier », si. */
const OCCASION = String.raw`(?!(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre|januar|februar|mae?rz|april|juni|juli|august|september|oktober|november|dezember|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|dicembre|no[ëe]l|bienvenue|parrainage|fid[ée]lit[ée]|performance|natale|benvenuto|weihnachten)(?!\w))`;
/** Qui, dans une entreprise : « notre directrice du restaurant gagne » parle d'elle, « notre restaurant gagne » non. */
const POSTE = {
  fr: String.raw`(?:direct(?:eur|rice)|cheff?e?|patron(?:ne)?|responsable|g[ée]rante?|employ[ée]e?|assistante?|coll[èe]gue|stagiaire|comptable|vendeu(?:r|se)|serveu(?:r|se)|cuisini(?:er|[èe]re))`,
  en: String.raw`(?:director|manager|boss|head|employee|assistant|colleague|intern|accountant|chef|waiter|waitress)`,
  de: String.raw`(?:direktor(?:in)?|chef(?:in)?|leiter(?:in)?|mitarbeiter(?:in)?|assistent(?:in)?|kolleg(?:e|in)|praktikant(?:in)?|buchhalter(?:in)?|koch|koe?chin)`,
  it: String.raw`(?:direttore|direttrice|capo|responsabile|dipendente|assistente|collega|stagista|contabile|cuoc[oa]|camerier[ea])`,
} as const;
/**
 * Une somme seule après « salaire » : la fourchette d'une annonce (« 45 000 à 50 000 € ») n'en est pas une, une année sans
 * devise non plus (« salaire 2026 »).
 */
const MONTANT = String.raw`(?!(?:19|20)\d\d(?!\d)(?! ?(?:${DEVISE}|${PERIODE})(?!\w)))(?:${DEVISE} ?)?${SOMME}(?! ?${DEVISE}? ?(?:[àa]|-|et|bis|to|and|und|a|e) ?${DEVISE}? ?\d)`;
/** L'avis d'un service de paie : le document est prêt, son contenu n'est pas là. */
const PAS_UN_AVIS = String.raw`(?!(?: [\wà-ÿ'-]{1,30}){0,6} (?:est|sont|is|are|ist|sind|è|e'|e|sono) (?:d[ée]sormais |maintenant |now |jetzt |ora )?(?:disponibles?|pr[êe]te?s?|en ligne|available|ready|online|bereit|verfue?gbar|pront[oaie]|disponibil[ei])(?!\w))`;

/** Les convictions, comme on les dit d'une personne ; suivies de « contre », « dans », une école ou un lieu, elles parlent d'autre chose. */
const FOI = {
  fr: String.raw`(?:musulmane?s?|juifs?|juives?|catholiques?|protestante?s?|bouddhistes?|hindoue?s?|hindouistes?|ath[ée]es?|mormone?s?|[ée]vang[ée]liques?|t[ée]moins? de j[ée]hovah|chr[ée]tien(?:ne)?s?|croyante?s?)(?!\w)(?! (?:contre|dans|en (?!dieu)|sur|errante?s?))`,
  en: String.raw`(?:muslims?|jewish|jews?|catholics?|protestants?|buddhists?|hindus?|sikhs?|mormons?|atheists?|jehovah's witness(?:es)?)(?!\w)(?! (?:schools?|church(?:es)?|universit(?:y|ies)|hospitals?|charit(?:y|ies)|holidays?|festivals?|cemeter(?:y|ies)|museums?|quarter|temples?|food|cuisine|deli|relief|owned))`,
  de: String.raw`(?:muslimisch|muslim(?:in|a|e|innen)?|moslem|jue?disch|juden?|jue?din(?:nen)?|katholisch|katholik(?:in|en)?|evangelisch|protestantisch|protestant(?:in|en)?|buddhist(?:in|en)?|hindus?|atheist(?:in|en)?|konfessionslos|zeug(?:e|in|en) jehovas)(?![\w-])`,
  it: String.raw`(?:musulman[oaie]|ebre[oa]|ebrei|cattolic(?:o|a|i|he)|protestant[ei]|buddist[aei]|ateo|atea|atei|induist[aei]|testimon[ei] di geova)(?!\w)(?! (?:l'|la |il |lo ))`,
} as const;
/** Les partis et leurs sigles, seulement après un vote ou une adhésion : seuls, « PS » ou « SP » sont aussi autre chose. */
const PARTI = {
  fr: String.raw`(?:udc|plr|ps|pss|verts(?! (?:pomme|olive|clairs?|fonc[ée]s?|sapin|menthe|anis|d'eau|bouteille|[ée]meraude|pastel|kaki|lime)(?!\w))|vert-e-s|[ée]cologistes|rn|rassemblement national|lfi|france insoumise|lr|r[ée]publicains|modem|pcf|reconqu[êe]te|macron|le pen|m[ée]lenchon|mcg|socialistes?|communistes?|extr[êe]me[- ](?:droite|gauche)|ptb|vlaams belang)(?!\w)(?! ?\d)`,
  en: String.raw`(?:labour|tory|tories|conservatives?|democrats?|democratic|republicans?|reform uk|lib dems?|greens?|trump|biden|harris|gop|snp)(?!\w)(?! ?\d)(?! (?:hours|rules|day|costs?|on the))`,
  de: String.raw`(?:svp|sp(?! fue?r)|fdp|glp|afd|cdu|csu|spd|bsw|oe?vp|fpoe?|neos|(?:grue?ne|linke)n?(?= ?[.,!?;:)]|$| (?:und|seit|weil|wie|aber|bei|gewae?hlt)(?!\w)))(?!\w)(?! ?\d)`,
  it: String.raw`(?:lega|pd|fratelli d'italia|forza italia|movimento (?:5|cinque) stelle|m5s|meloni|salvini|udc|plr|verdi|rifondazione)(?!\w)(?! ?\d)`,
} as const;
/** « Er ist links » dit un bord politique ; « mein Auto ist links », une place : seulement un pronom ou un proche. */
const BORD_DE = String.raw`ich|du|er|sie|wir|ihr|(?:mein|dein|sein|ihr|unser|euer)e? (?:vater|mutter|bruder|schwester|sohn|tochter|mann|frau|freund(?:in)?|chef(?:in)?|kolleg(?:e|in)|nachbar(?:in)?|partner(?:in)?|eltern|familie|onkel|tante)`;
/** Un vote pour une couleur ou un côté, dans la même phrase : un logo, une maquette (« je vote à gauche, le logo de droite… »). */
const DU_DESIGN = String.raw`(?:logos?|maquettes?|palettes?|couleurs?|bleus?|rouges?|ic[ôo]nes?|boutons?|visuels?|colou?rs?|blues?|layouts?|buttons?|designs?|mockups?|farben?|colori?|bozza)`;
/** Une fonction et son parti. « Le maire PLR de Nyon » ne dit que la fonction ; « Paul est le candidat UDC » dit quelqu'un. */
const ELU = String.raw`(?:conseill(?:er|[èe]re)|d[ée]put[ée]e?|[ée]lue?|candidate?|s[ée]nat(?:eur|rice)|maire|syndique?|municipale?)(?: (?:communale?|municipale?|cantonale?|nationale?|r[ée]gionale?|aux? \w{1,20}))? ${PARTI.fr}`;
/** Une place sur une image (« Paul est de gauche sur la photo »), pas un bord politique. */
const PAS_SUR_UNE_IMAGE = String.raw`(?! (?:sur|dans|de|nella|sulla|in|im|auf dem) ?(?:la |le |les |l'|une? |cette |ce |votre |notre |ma |mon )?(?:photos?|images?|visuels?|[ée]crans?|pages?|plans?|sch[ée]mas?|dessins?|captures?|maquettes?|affiches?|cartes?|foto|immagine|schermo|bild|bildschirm)(?!\w))`;
const PAS_DU_DESIGN = String.raw`(?<!\b${DU_DESIGN}(?!\w)[^.!?]{0,90})(?![^.!?]{0,80}\b${DU_DESIGN}(?!\w))`;
/** Après un vote : un parti nommé (« UDC ») n'est jamais une couleur ni un côté, « les verts » ou « à gauche » peuvent l'être. */
const VOTE_SANS_DESIGN = String.raw`(?:(?<!(?:verts|vert-e-s|gauche|droite|greens?|verdi|sinistra|destra|grue?nen?|linken?))|${PAS_DU_DESIGN})`;

/**
 * La santé et le droit, un concept par ligne, tenus au même niveau en français, anglais, allemand et italien : un concept
 * ajouté dans une langue l'est dans les quatre (essai : test/classe-a-langues.test.ts).
 *
 * Ils se lisent sur la lecture du vocabulaire (`lectureVocabulaire`) de chaque lecture du texte : les apostrophes en « ' »,
 * les tirets en « - », toute suite de blancs en une espace, « _ » en espace, un mot en CamelCase coupé. Une exclusion écrite
 * avec une espace vaut donc aussi pour deux espaces ou une fin de ligne. Les motifs sont écrits sans accents : la lecture
 * signe à signe (`lectures`) retire les marques (« Ärztin » y devient « Arztin »), et \b ne compte pas une lettre accentuée
 * comme une lettre dans le texte tel quel. Une voyelle allemande à tréma s'écrit aussi suivie d'un e (« Aerztin ») : le
 * motif porte « ae? » à sa place. Seule exception aux accents, « disabilità » : sans accent, c'est le verbe « désactive ».
 * La fin d'un mot se lit par (?!\w), qui vaut \b après une lettre ASCII et reste juste après une lettre accentuée.
 *
 * Un mot ambigu seul n'y entre pas, ou seulement dans une tournure sans doute : Gericht (le plat), Recht, Verfahren,
 * Prozess, Praxis, Behandlung, Pflege, Rezept, Anzeige, Richter, Krebs (le crabe, un nom de famille), sucht (le verbe),
 * klagen ; processo, causa, cura, ricetta, paziente, dottore, legale, giudice, litigio, autista (le chauffeur) ; patient,
 * droit, juge, santé, clinique, plaintes et litiges d'un service client ; trial, court, judge, complaint, disabled, aids,
 * custody, sue, verdict. Le notaire, la poursuite pour dettes (Betreibung), les primes et contrats d'assurance maladie n'y
 * sont pas : une caisse maladie ne fait A qu'avec une maladie ou un soin (choix de Julien, PR 648). Un faux positif renvoie
 * toute une tâche aux modèles maison, ou bloque une action.
 *
 * Chaque motif part d'un début de mot (\b) et ne lit qu'un mot ou une courte tournure depuis là : le temps reste linéaire.
 */
export const CONCEPTS_A: readonly ConceptA[] = [
  // Santé
  {
    concept: "diagnostic",
    sauf: String.raw`diagnosti\w* (?:immobilier|[ée]nerg|de performance|technique|amiante|plomb|termites|dpe|du (?:v[ée]hicule|moteur|syst[èe]me|r[ée]seau))`,
    fr: String.raw`diagnosti\w*`,
    en: String.raw`diagnosed|(?:medical|clinical|psychiatric|cancer|terminal|his|her|my|their) diagnos(?:is|es)`,
    de: String.raw`(?:die|eine|meine|deine|seine|ihre|ihrer|seiner|ae?rztliche[nr]?|medizinische[nr]?) diagnose\w*|diagnose:|diagnostiz\w*`,
    it: String.raw`diagnosi|diagnosticat[oaie]`,
  },
  {
    concept: "ordonnance et médicaments",
    sauf: String.raw`prescriptions? (?:techniques?|de (?:vente|s[ée]curit[ée]|montage|pose|mise en [œo]uvre|construction|l'architecte)|g[ée]n[ée]rales|particuli[èe]res|r[ée]glementaires|d'(?:usage|entretien|utilisation|installation))|\w*medikamentenschra?e?nk\w*`,
    fr: String.raw`ordonnances?|m[ée]dicaments?|antibiotiques?|antid[ée]presseurs?|m[ée]thadone|antir[ée]trovira\w*|insuline|(?:sous|prend du|prendre du|traitement au) lithium`,
    en: String.raw`prescriptions?|medications?|medicines?|antibiotics?|antidepressants?|methadone|antiretrovira\w*|insulin|(?:on|takes|taking|prescribed) lithium`,
    de: String.raw`\w*medikament\w*|antibiotik\w*|antidepressiv\w*|\w*pharmaka|methadon\w*|antiretrovira\w*|insulin\w*|(?:nimmt|nehme|nehmen|unter|bekommt) lithium`,
    it: String.raw`farmac[oi]|antibiotic[oi]|antidepressiv[oi]|psicofarmac[oi]|metadone|antiretrovira\w*|insulina|(?:prende il|prendo il|in terapia con|sotto|assume) litio`,
  },
  {
    concept: "médical",
    sauf: String.raw`m[ée]dical (?:insurance|aid)|medizin(?:technik|produkt)\w*`,
    fr: String.raw`m[ée]dica\w*|m[ée]decine|(?:probl[èe]mes?|[ée]tat|raisons?) de sant[ée]|certificat m[ée]dical`,
    en: String.raw`medical\w*|health (?:condition|issues?|problems?|records?)|sick note|doctor's note`,
    de: String.raw`medizin\w*|ae?rztlich\w*|gesundheit(?:szustand|sproblem\w*|lich\w*)|arbeitsunfae?hig\w*`,
    it: String.raw`medica|medicina|(?:stato|problemi?|motivi) di salute|certificato medico`,
  },
  {
    concept: "médecin",
    avant: String.raw`famiglia |casa |villa |palazzo |cappelle |de' `,
    sauf: String.raw`doctors? of (?:philosophy|science|law|arts|letters|business|education|music|divinity)`,
    fr: String.raw`m[ée]decins?|chez (?:le|mon|un) (?:docteur|toubib)|(?:chez )?(?:le|la|mon|ma|son|sa|votre|notre) g[ée]n[ée]raliste`,
    en: String.raw`doctors?|physicians?|medics?|(?:my|our|your|his|her|the) gp|gp (?:appointment|surgery)`,
    // Le dentiste (Zahnarzt) en est ; le vétérinaire (Tierarzt), le thé noir (Schwarztee), « verharzt » non.
    de: String.raw`(?!\w*(?:tier|schw|verh)ae?rzt)\w*ae?rzt\w*|(?:beim|zum) doktor`,
    it: String.raw`medic[oi]|medichessa|dal (?:dottore|medico)`,
  },
  {
    concept: "soignants",
    sauf: String.raw`dermatolog\w*[ -]?(?:test\w*|cosm[ée]ti\w*|getestet|testat[oa])|dermatologically|dermatologicamente|neurolog\w* of design`,
    fr: String.raw`infirmi\w*|aides?-soignant\w*|sages?-femmes?|ost[ée]opathes?|chirurg\w*|p[ée]diatres?|gyn[ée]co(?:logues?)?|dentistes?|kinés?|(?:chez (?:le|la|mon|ma|un|une) |s[ée]ances? de |rendez-vous (?:chez le|de) |mon |ma |du |au )kines?|physios?|(?:onco|cardio|neuro|dermato)log\w*`,
    en: String.raw`nurses?|nursing (?:home|care)|midwi(?:fe|ves)|osteopaths?|surgeons?|surger(?:y|ies)|pediatricians?|gyn(?:a)?ecologists?|paramedics?|dentists?|physios?|(?:onco|cardio|neuro|dermato)log\w*`,
    de: String.raw`krankenpfleg\w*|krankenschwester\w*|altenpfleg\w*|pflege(?:fach\w*|kraft\w*|heim\w*|dienst\w*|personal|bedue?rftig\w*)|spitex|hebamme\w*|osteopath\w*|chirurg\w*|gynae?kolog\w*|physio(?:s|termin\w*|praxis)?|(?:onko|kardio|neuro|dermato)log\w*`,
    it: String.raw`infermier\w*|badant[ei]|ostetric\w*|osteopat[ai]|chirurg\w*|pediatr[ai]|ginecolog[oaie]|dentist[ai]|fisio|(?:onco|cardio|neuro|dermato)log[oaie]\w*`,
  },
  {
    concept: "psychologue et psychiatre",
    fr: String.raw`psychologues?|\w*psychiat(?:r|er)\w*|schizophr\w*`,
    en: String.raw`psychologists?|\w*psychiat(?:r|er)\w*|schizophr\w*`,
    de: String.raw`\w*psycholog(?:e|en|in|innen)|\w*psychiat(?:r|er)\w*|schizophr\w*`,
    it: String.raw`psicolog[oaie]|\w*psichiatr\w*|schizofreni\w*`,
  },
  {
    concept: "thérapie",
    fr: String.raw`\w*therap\w*|chimio`,
    en: String.raw`\w*therap\w*|chemo`,
    de: String.raw`\w*therap\w*|chemo`,
    it: String.raw`(?:psico|fisio|chemio|radio|logo|ergo|immuno)?terap\w*|chemio`,
    es: String.raw`terapia`,
  },
  {
    // Une caisse ou une assurance maladie seule n'est pas un soin : ses primes et ses contrats restent hors de la classe A.
    concept: "maladie",
    // Une rue (« Krankenhausstrasse 2 »).
    sauf: String.raw`\w*krankenhaus(?:strasse|stra[sß]e|gasse|weg|platz|allee)\w*`,
    fr: String.raw`(?<!(?:assurances?|caisses?|cotisations?|primes?)[- ])maladies?|malades?`,
    en: String.raw`illness\w*|diseases?|sick (?:leave|days?|pay)`,
    de: String.raw`(?!kinderkrankheit)\w*krankheit\w*|erkrank\w*|(?<!das |es )(?:bin|ist|sind|bist|seid|war|waren|wurde|wurden|werde|seit|schwer|chronisch|psychisch) krank|todkrank\w*|krankgeschrieben|krankmeldung\w*|krankschreibung\w*|kranken(?!kasse|versicher)\w*`,
    it: String.raw`(?<!(?:assicurazion[ei]|cass[ae]) )malatti\w*|(?<!cass[ae] )malat[oaie]`,
    es: String.raw`enfermedad\w*`,
  },
  {
    // Le nom, ou l'adjectif dans une tournure de soin : « allergic to scope creep » (le catalogue) n'en est pas une.
    concept: "allergie",
    fr: String.raw`allergies?|(?:r[ée]actions?|asthme|rhinite|choc) allergiques?|allergiques? (?:aux?|[àa] la|[àa] l'|au) (?:arachides|noix|fruits [àa] coque|gluten|lactose|pollens?|chats?|acariens|p[ée]nicilline|piq[ûu]res?|abeilles|gu[êe]pes|crustac[ée]s|fruits de mer|[œo]ufs?|lait|soja|bl[ée]|latex|poils|poissons?|antibiotiques?|m[ée]dicaments?)`,
    en: String.raw`allerg(?:y|ies)|allergic (?:reactions?|rhinitis|asthma|shock)|allergic to (?:\w+ )?(?:nuts|peanuts|tree nuts|shellfish|penicillin|gluten|lactose|pollen|cats?|dogs?|dust|latex|eggs?|milk|dairy|soy|wheat|seafood|fish|bees?|wasps?|antibiotics?|medications?|stings?)`,
    de: String.raw`allergie(?:n)?|allergiker\w*|allergische[nrs]? (?:reaktion\w*|schock|asthma|schnupfen)|allergisch (?:gegen|auf) (?:\w+ )?(?:nue?sse|erdnue?sse|gluten|laktose|pollen|katzen|hunde|hausstaub|penicillin|latex|eier|milch|soja|weizen|meeresfrue?chte|fisch|bienen|wespen|antibiotika|medikamente)`,
    it: String.raw`allergi(?:a|e)|(?:reazion[ei]|asma|rinite|shock) allergic[oaih]e?|allergic[oaih]e? (?:a|al|alla|alle|ai|agli) (?:arachidi|noci|frutta a guscio|glutine|lattosio|polline|pollini|gatti|cani|acari|penicillina|lattice|uova|latte|soia|frumento|crostacei|frutti di mare|pesce|api|vespe|antibiotici|farmaci)`,
  },
  {
    concept: "maladies chroniques",
    fr: String.raw`diab[èe]t\w*|alzheimer|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)|[ée]pilep\w*|scl[ée]rose en plaques|autism\w*|autistes?|autistique\w*`,
    en: String.raw`diabet\w*|alzheimer'?s?|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)(?:'?s)?|epilep\w*|multiple sclerosis|autism\w*|autistic\w*`,
    de: String.raw`diabet\w*|alzheimer|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)|epilep\w*|multiple sklerose|autismus|autist(?:in|innen|en)|autistisch\w*`,
    it: String.raw`diabet\w*|alzheimer|(?<!loi de |legge di )parkinson(?!(?:'?s)? law|sche)|epiless\w*|sclerosi multipla|autismo|autistic[oaih]e?`,
  },
  {
    concept: "cancer",
    avant: String.raw`mechanic |code |data |design `,
    fr: String.raw`cancers?|tumeurs?|leuc[ée]mi\w*|biopsies?|m[ée]tastase\w*`,
    en: String.raw`cancers?|tumou?rs?|leuka?e?mi\w*|biops(?:y|ies)|metasta\w*`,
    de: String.raw`\w*tumor\w*|leukae?mi\w*|biopsie\w*|metasta\w*|(?:brust|darm|lungen|haut|prostata|blut|magen|knochen|gebae?rmutterhals|bauchspeicheldrue?sen|hoden|eierstock)krebs|krebs(?:erkrank\w*|diagnose|patient\w*|behandlung|therapie|zell\w*|vorsorge|leiden)|(?:hat|habe|hast|hatte|an|gegen) krebs`,
    it: String.raw`cancro|tumor[ei]|leucemi\w*|biopsi[ae]|metasta\w*`,
  },
  {
    concept: "santé courante",
    sauf: String.raw`heart attack (?:sale|deal|price|offer)s?`,
    fr: String.raw`avc|infarctus|crises? cardiaques?|h[ée]patites?|aux urgences|prises? de sang|analyses? de sang|r[ée]sultats? d'analyses? (?:de sang|m[ée]dicales|sanguines)|arr[êe]ts? de travail|covid long|positi(?:f|ve) au covid|(?:j'ai|il a|elle a|ils ont|ai eu|a eu|attrap[ée]e?) (?:le )?covid|infections? sexuellement transmissibles?|d[ée]pistage (?:des |d'une )?(?:ist|mst)|(?:parcours|une|la|en) pma|f[ée]condation in vitro|assurance[- ]invalidit[ée]|rente ai|dialyses?|(?:(?:mon|ma|son|sa|une|leur|passer une|pass[ée]e? une) |l'|r[ée]sultats? de (?:l'|mon |son )?)irm`,
    en: String.raw`(?:had|has|have|suffered|suffering|after) a stroke|stroke patients?|heart attacks?|hepatitis|emergency room|(?:in|to) the er|blood (?:tests?|work)|long covid|(?:tested|tests) positive for covid|(?:have|has|had|got|caught) covid|sexually transmitted|stds|stis|an (?:std|sti)|ivf|disability insurance|dialysis|(?:my|his|her|their|an|the) mri(?: scan)?|mri (?:scan|results)`,
    de: String.raw`schlaganfall\w*|\w*infarkt\w*|hepatitis|notaufnahme|blutuntersuchung\w*|blutwerte|blutbild|long covid|(?:positiv auf|habe|hat|hatte) (?:corona|covid)|corona-?positiv|kue?nstliche befruchtung|ivf|iv-(?:rente|anmeldung|stelle|verfahren|entscheid|abkla?e?rung\w*)|invalidenversicherung|dialyse\w*|(?:ein|eine|das|mein|meine|zum|im) (?:mrt|mri)|mrt-(?:termin|untersuchung|bild\w*)`,
    it: String.raw`ictus|(?:un|l'|ha avuto un|colpito da) infarto|infarto (?:del miocardio|cardiaco)|epatite|pronto soccorso|(?:esami|analisi) del sangue|long covid|positiv[oa] al covid|(?:ho|ha|hanno|avuto|preso) (?:il )?covid|malattie sessualmente trasmissibili|(?:la|una) pma|procreazione (?:medicalmente )?assistita|fecondazione assistita|rendita ai|dialisi|risonanza magnetica|(?:la|una|mia|sua) rmn`,
  },
  {
    concept: "dépression et santé mentale",
    sauf: String.raw`(?:d[ée]pressions?|depression(?:en|i|e)?) (?:atmosph|atmosf|tropic)`,
    avant: String.raw`tropical |tropicale |tropische |tropischen |tropicali `,
    fr: String.raw`d[ée]pressions?|d[ée]pressi(?:f|fs|ve|ves)|suicid\w*`,
    en: String.raw`depressions?|depressive|(?:i'm|i am|i was|i've been|he's|she's|he is|she is|he was|she was|they're|they are|you're|you are|feel|feels|feeling|felt|clinically|severely) depressed|suicid\w*`,
    de: String.raw`depression(?:en)?|depressiv\w*|suizid\w*|selbstmord\w*`,
    it: String.raw`depression[ei]|depress[oa]|suicid\w*`,
  },
  {
    concept: "santé mentale et dépendances",
    sauf: String.raw`bipolar\w* (?:transistor\w*|junction|stepper|motor\w*|electrode\w*|elektrode\w*|plate\w*|cell\w*)|adhd-(?:friendly|aware)`,
    fr: String.raw`sant[ée] mentale|troubles? anxieux|anxi[ée]t[ée] g[ée]n[ée]ralis[ée]e|crises? d'(?:angoisse|anxi[ée]t[ée])|souffre d'anxi[ée]t[ée]|(?:fait|faire|fais|en|un|son|mon|ma|sa|leur|apr[èe]s (?:un|son|mon|sa)) burn-?out|burn-?out depuis|bipolaires?|tdah|alcooliques?|alcoolisme|addictions?|d[ée]pendance (?:[àa] l'alcool|aux? (?:drogues?|jeux?|opiac[ée]s|m[ée]dicaments?)|affective)|toxicomane\w*|d[ée]sintox\w*|sevrage (?:alcoolique|tabagique|aux? \w+)|anorexi\w*|boulimi\w*|toxicomani\w*|(?<!du )(?<!de l')sevrages?(?! (?:du |de (?:l'|la |mon |ma |son |sa )?)?(?:b[ée]b[ée]|nourrisson|enfant|allaitement|sein|chaton|veau|agneau|chiot))|(?:suivi|accompagnement|soutien) psychologique`,
    en: String.raw`mental health|anxiety (?:disorder|attacks?)|social anxiety|panic attacks?|suffers? from anxiety|(?:recovering from|suffering from|suffers from|had|has|have|in|after|my|his|her|their) (?:a )?burn-?out|burn-?out since|burned out|burnt out|bipolar|adhd|alcoholics?|alcoholism|addiction|drug addicts?|in rehab|rehab (?:center|centre|clinic|facility)|went to rehab|(?:in|through) (?:withdrawal|detox)|anorexi\w*|bulimi\w*|substance abuse|drug abuse|withdrawal symptoms|psychological (?:support|counselling|counseling|treatment)|counsell?ing sessions`,
    de: String.raw`psychische (?:gesundheit|erkrankung\w*|probleme|stoe?rung\w*)|angststoe?rung\w*|panikattacke\w*|(?:ein|einen|einem|im|mein|meinen|sein|seinen|ihr|ihren|hat|hatte|habe|nach dem|nach einem|wegen|wegen eines|wegen einem) burn-?outs?|burn-?out seit|bipolar\w*|adhs|alkoholkrank\w*|alkoholiker\w*|(?:alkohol|drogen|spiel|mager|ess|tabletten|medikamenten|nikotin|heroin|kokain|opiat)sucht\w*|sucht(?:klinik|kranke?\w*|krankheit|beratung|therapie|problem\w*|erkrank\w*|mittel)\w*|(?:alkohol|drogen|spiel|tabletten)?sue?chtig\w*|reha(?:-?klinik(?:en)?|-?zentrum|-?zentren|aufenthalt\w*)?|(?:alkohol|drogen|nikotin|heroin|opiat|medikamenten)entzug\w*|entzugs(?:klinik|therapie|programm|erscheinung)\w*|(?:im|in den|kalten|kalter) entzug|bulimi\w*|anorexi\w*|drogenabhae?ngig\w*|psychologische (?:betreuung|begleitung|behandlung|unterstue?tzung)`,
    it: String.raw`salute mentale|disturb[oi] (?:d'ansia|bipolare|alimentar[ei]|mental[ei])|attacchi? di panico|(?:attacchi|crisi|soffre) d'ansia|(?:un|in|il suo|il mio|ha avuto un|avuto un|dopo un) burn-?out|burn-?out da|bipolare|adhd|alcolizzat[oaie]|alcolista|dipendenza (?:da|dall'|dalla|dal|dai|dagli|dalle) ?(?:alcol|alcool|droga|droghe|gioco|farmaci|cocaina|eroina)|tossicodipenden\w*|(?:centro di |in )riabilitazione|riabilitazione (?:motoria|cardiologica|neurologica|psichiatrica)|anoressi\w*|bulimi\w*|crisi di astinenza|astinenza da|(?:supporto|sostegno|percorso|aiuto) psicologico`,
  },
  {
    concept: "grossesse",
    sauf: String.raw`enceintes? (?:bluetooth|connect|portable|acoustique|sans fil|sonore|hi-?fi|de (?:s[ée]curit[ée]|l'[ée]tablissement|la ville|du ch[âa]teau)|ext[ée]rieure|fortifi[ée]e)`,
    fr: String.raw`grossesses?|enceintes?|avortements?|fausses? couches?|ivg`,
    en: String.raw`pregnan\w*|abortions?|miscarriages?`,
    de: String.raw`\w*schwanger\w*|abtreibung\w*|fehlgeburt\w*`,
    it: String.raw`incinta|gravidanz[ae]|abort[oi]`,
    es: String.raw`embarazada`,
  },
  {
    concept: "hospitalisation",
    sauf: String.raw`hospitals? (?:road|street|st|lane|avenue|ave|drive|hill|way|square)|\w*(?:spital|krankenhaus|klinik|ospedale)(?:strasse|stra[sß]e|gasse|weg|platz|allee)\w*`,
    avant: String.raw`(?:rue|avenue|av\.|chemin|place|route|boulevard|bd|quai|impasse|all[ée]e|passage|sentier) (?:de l'|de la |du |des |de )?|(?:via|viale|piazza|piazzale|vicolo|corso|largo) (?:dell'|del |della |degli )?|(?:tier|fahrrad|velo|handy|puppen|auto|computer|pc|schuh|uhren)-`,
    fr: String.raw`hospitalis\w*|h[ôo]pita(?:l|ux)`,
    en: String.raw`hospitali[sz]\w*|hospitals?`,
    // Spital et Klinik en fin de mot composé (Kantonsspital, Privatklinik), pas une rue (Spitalgasse) ni un atelier (Velo-Klinik).
    de: String.raw`hospitalisi\w*|\w*spital(?:ae?ler|ae?lern|s|aufenthalt|eintritt)?|krankenhaus\w*|(?!\w*(?:tier|fahrrad|velo|handy|puppen|auto|computer|pc|schuh|uhren)klinik)\w*klinik(?:um|en|aufenthalt)?`,
    it: String.raw`ospedal\w*|ricoverat[oaie]|ricovero (?:in|ospedaliero)`,
  },
  {
    concept: "séropositivité",
    fr: String.raw`s[ée]ropo(?:s|sitif\w*|sitiv\w*)?|vih|sida`,
    en: String.raw`hiv`,
    de: String.raw`hiv-positiv\w*|hiv`,
    it: String.raw`sieropositiv[oaie]|hiv`,
  },
  {
    concept: "handicap",
    fr: String.raw`handicap\w*|invalidit[ée]|infirmit[ée]s?`,
    en: String.raw`disabilit(?:y|ies)|invalidity`,
    de: String.raw`(?:mit|eine[rn]?|seine[rn]?|ihre[rn]?|meine[rn]?|deine[rn]?|unsere[rn]?|geistige[rn]?|koe?rperliche[rn]?|psychische[rn]?|schwere[rn]?|kognitive[rn]?) behinderung(?:en)?|behindertenausweis\w*|schwerbehindert\w*|invaliditae?t\w*`,
    // « disabilità » avec son accent ; sans lui, c'est le verbe (« disabilita la notifica »), sauf dans une tournure de nom.
    it: String.raw`disabilit[àÀ]|disabilita'|(?:la|sua|mia|tua) disabilita (?:di|del|della|dei|delle)|(?:con|portatore di|portatori di|affett[oa] da) disabilita|disabil[ei]|invalidit[àÀ]`,
  },
  {
    concept: "violences",
    sauf: String.raw`rape ?seed\w*|rapes? (?:oil|field)`,
    fr: String.raw`violences? (?:conjugales?|domestiques?|sexuelles?)|viols?|agressions? sexuelles?|harc[èe]lement sexuel|abus sexuels?|attouchements?|ordonnance de protection|inceste|p[ée]dophil\w*`,
    en: String.raw`domestic (?:violence|abuse)|rapes?|raped|raping|rapists?|sexual(?:ly)? (?:assault\w*|abuse\w*|harass\w*)|restraining order|child abuse|incest|pedophil\w*`,
    de: String.raw`hae?usliche gewalt|vergewaltig\w*|sexuelle[nr]? (?:belae?stigung|gewalt|ue?bergriff\w*|missbrauch)|sexueller missbrauch|kindesmissbrauch|kontaktverbot\w*|rayonverbot\w*|annae?herungsverbot\w*|gewaltschutz\w*|inzest`,
    it: String.raw`violenz[ae] (?:domestic[ah]e?|sessual[ei]|di genere)|stupr[oi]|stuprat[oaie]|molestie sessuali|abus[oi] sessual[ei]|ordine (?:restrittivo|di protezione)|divieto di avvicinamento|pedofil\w*|incesto|femminicidi\w*`,
  },

  // Droit
  {
    concept: "avocat",
    sauf: String.raw`avocats? (?:bien |tr[èe]s )?m[ûu]rs?|avocats? (?:et|aux) crevettes`,
    avant: String.raw`[0-9] |salade d'|toast [àa] l'|tartine [àa] l'|pur[ée]e d'`,
    fr: String.raw`avocat(?:e|es|s)?|juristes?|conseill(?:er|ère|ere)s? juridiques?`,
    en: String.raw`lawyers?|attorneys?|solicitors?|barristers?|paralegals?|legal (?:counsel|advisor)`,
    de: String.raw`\w*anwalt\w*|advokat\w*|jurist(?:in|innen|en)?|rechtsberat\w*|strafverteidig\w*`,
    it: String.raw`avvocat\w*|giurist[aei]|consulent[ei] legal[ei]`,
    es: String.raw`abogad[oa]s?`,
  },
  {
    concept: "huissier",
    fr: String.raw`huissiers?`,
    en: String.raw`bailiffs?`,
    de: String.raw`gerichtsvollzieher\w*`,
    it: String.raw`ufficial[ei] giudiziari[oi]`,
  },
  {
    concept: "procès",
    sauf: String.raw`proc[èe]s[- ]verba`,
    fr: String.raw`proc[èe]s|judiciair\w*|prud'?hom\w*|en justice|cour d'(?:appel|assises)|cour de cassation|assignations? (?:en justice|[àa] compara[iî]tre)|jugements? (?:rendu|du tribunal|de divorce|d[ée]finitif|par d[ée]faut)|(?:le|un) jugement a [ée]t[ée] rendu|convoqu[ée]e?s? (?:au commissariat|[àa] la gendarmerie|par la police|au tribunal|devant le juge)|convocation (?:au commissariat|[àa] la gendarmerie|de la police|au tribunal)|sursis (?:avec mise [àa] l'[ée]preuve|probatoire)|(?:peine|prison|emprisonnement|mois|ans) (?:de prison )?avec sursis|demandes? d'asile|requ[ée]rant(?:e|s|es)? d'asile|demandeu(?:r|se|rs|ses) d'asile`,
    en: String.raw`lawsuits?|sued|court (?:case|hearing|order|date|ruling)s?|in court|courtroom|judicial\w*|subpoena\w*|(?:we're|i'm|they're|we are|i am|they are|he's|she's|is|are) suing|(?:going to|will|gonna|threatened to|want to|decided to) sue (?:them|him|her|us|you|me|the|my|our|their)|pleaded (?:guilty|not guilty)|pled guilty|on probation|probation officer|(?:on|out on|released on|granted|denied) parole|parole (?:officer|board|hearing)|guilty verdict|jury verdict|(?:the )?court ruled|small claims court|criminal trial|on trial|stand trial|(?:the )?judge ruled|summoned (?:to court|by the police)|police summons|asylum (?:applications?|seekers?|claims?|requests?|cases?)|applied for asylum`,
    de: String.raw`(?:gerichts|straf|zivil)prozess\w*|(?:straf|ermittlungs|gerichts|zivil|schlichtungs|scheidungs|asyl)verfahren\w*|schlichtungs(?:stelle|behoe?rde)\w*|gerichtlich\w*|gerichts(?:termin|verhandlung|urteil|beschluss|kosten|akte)\w*|das urteil ist gefallen|urteil des \w*gerichts|berufung (?:einlegen|eingelegt|einreichen|eingereicht)|in berufung (?:gehen|gegangen)|vorladung\w*|(?:auf|zur|ohne|mit) bewae?hrung|bewae?hrungs(?:strafe|helfer\w*|frist|auflage\w*)\w*|asyl(?:antrag|gesuch|bewerber|suchend|verfahren)\w*`,
    it: String.raw`processo (?:penale|civile)|causa (?:legale|civile|penale|di divorzio)|(?:fare|fatto|faccio|fa) causa|giudiziari\w*|giudizial[ei]|sentenz[ae] (?:del tribunale|di (?:primo grado|appello|condanna|divorzio|separazione)|definitiva|della corte)|citazion[ei] in giudizio|citat[oa] in giudizio|ricorso in appello|corte d'(?:appello|assise)|corte di cassazione|libert[àa] (?:vigilata|condizionale)|affidamento in prova|convocat[oa] (?:in questura|dai carabinieri|in procura|dalla polizia)|richiest[ae] d'asilo|richiedent[ei] asilo|domand[ae] d'asilo`,
    es: String.raw`demanda judicial`,
  },
  {
    concept: "tribunal",
    fr: String.raw`tribuna(?:l|ux)\w*|juge (?:d'instruction|des enfants|aux affaires familiales)|devant (?:le|la) juge`,
    en: String.raw`tribunal\w*`,
    // Les tribunaux nommés (Bezirksgericht, Handelsgericht…), jamais un plat (Hauptgericht, Fischgericht) ni « gerichtet ».
    de: String.raw`vor gericht|\w*(?:amts|bezirks|land|landes|kantons|ober|bundes|arbeits|familien|straf|zivil|verwaltungs|schieds|sozial|jugend|appellations|kassations|berufungs|kriminal|handels|miet|finanz|steuer|patent|militae?r|schwur|schoe?ffen|kreis|polizei|friedens|insolvenz|nachlass|vormundschafts|verfassungs|vollstreckungs|register|scheidungs)gericht(?:s|e|en|es|shof)?|gerichtshof\w*|gericht (?:hat|hatte) (?:entschieden|geurteilt|verurteilt|abgewiesen|festgestellt|angeordnet)|gericht (?:entschied|urteilte|verurteilte|ordnete)`,
    it: String.raw`tribunal[ei]|giudice (?:di pace|istruttore|tutelare|del lavoro|penale|civile|delle indagini)|davanti al giudice`,
  },
  {
    // La plainte d'un client (« gestion des plaintes », SAV) n'en est pas une : seulement la plainte en justice.
    concept: "plainte",
    sauf: String.raw`denunci[ae] dei redditi`,
    fr: String.raw`port(?:e|es|ons|ez|ent|er|ais|ait|erai|era|erons|eront)? plainte|(?:d[ée]p[ôo]t|d[ée]pos[ée]e?s?|retir[ée]e?s?|classement) (?:de |d'une |une |sa |ma |la |leur |notre )?plainte|plaintes? (?:contre|p[ée]nales?|aupr[èe]s de la police|pour (?:vol|agression|harc[èe]lement|viol|escroquerie|fraude|diffamation|violences?))`,
    en: String.raw`pressed charges|criminal (?:charges?|complaint)|charged with (?:murder|theft|fraud|assault|dui|drunk driving|a crime|a felony|a misdemeanor|manslaughter|rape|battery|possession|burglary|robbery|harassment)|criminally charged`,
    de: String.raw`klage|anklage\w*|sammelklage\w*|klageschrift\w*|verklag\w*|strafanzeige\w*|anzeige (?:erstattet|erstatten|gegen)`,
    it: String.raw`denunci[ae]|denunciat[oaie]|querel[ae]`,
  },
  {
    concept: "litige",
    fr: String.raw`litiges? (?:judiciaires?|prud'?homa(?:l|ux)|(?:(?:a|ont) [ée]t[ée] )?port[ée]s? (?:devant|en justice)|devant (?:le|les|la) (?:tribuna\w*|juge\w*|prud'?hom\w*|justice))|contentieux (?:judiciaire|p[ée]nal|prud'?homal|devant)`,
    en: String.raw`litigation`,
    de: String.raw`rechtsstreit\w*`,
    it: String.raw`contenzios[oi] (?:giudiziari[oi]|legal[ei]|penal[ei]|civil[ei]|in tribunale)|controversia legale|lite giudiziaria|vertenza legale`,
  },
  {
    concept: "mise en demeure",
    fr: String.raw`mises? en demeure`,
    en: String.raw`cease and desist`,
    de: String.raw`abmahnung\w*`,
    it: String.raw`(?:una|la|lettera di|ricevuto una|mandato una) diffida|diffida (?:legale|formale|ad adempiere)|messa in mora`,
  },
  {
    concept: "garde à vue",
    fr: String.raw`garde [àa] vue|mis(?:e)? en examen|inculp\w*|incarc[ée]r\w*|d[ée]tention provisoire|en prison|prison depuis|(?:sorti|sortie|lib[ée]r[ée]e?) de prison|d[ée]tenu(?:e|s|es)? depuis`,
    en: String.raw`(?:was|were|been|got|get|being|is|are|be|police) arrested|arrested (?:for|on suspicion|after)|taken into custody|police custody|remanded in custody|indicted|incarcerat\w*|jailed|in prison|prison sentence|in jail|(?:out of|released from|got out of) (?:prison|jail)|behind bars`,
    de: String.raw`festgenommen|(?:wurde|wurden|worden|wird|werden) verhaftet|verhaftung\w*|untersuchungshaft|polizeigewahrsam|gefae?ngnis\w*|haftstrafe\w*|angeklagt\w*|justizvollzugsanstalt\w*|in haft|(?:aus der|nach der) haft`,
    it: String.raw`arrestat[oaie]|custodia cautelare|fermo di polizia|in carcere|carcerat[oaie]|l'imputat[oa]|imputat[oaie] (?:di|per) (?:omicidio|furto|frode|truffa|rapina|corruzione|lesioni|violenza|stalking|reato|reati)|carcere da(?:l|ll'|lla)?|(?:uscit[oa]|scarcerat[oa]) dal carcere|(?:e|sono|era|erano|ex|un|una|il|i|come) detenut[oaie]`,
  },
  {
    concept: "condamnation",
    fr: String.raw`condamn\w*|casier judiciaire|(?:mon|son|ton|leur|sa) casier(?! (?:de |du |des |[àa] |au |dans |n°|num[ée]ro|\d))|(?:un|sans) casier(?= judiciaire| vierge| charg)`,
    en: String.raw`convicted|sentenced to|criminal record|(?:my|his|her|their|a|no) (?:police|prison) record`,
    de: String.raw`verurteil\w*|vorbestraft\w*|strafregister\w*|strafbefehl\w*|vorstrafen?(?:register)?`,
    it: String.raw`condann\w*|fedina penale|precedenti penali|casellario giudiziale`,
  },
  {
    concept: "divorce et famille",
    fr: String.raw`divorc\w*|pension alimentaire|droit de garde|garde (?:altern[ée]e|exclusive)|droit (?:de la famille|p[ée]nal|des successions|d'asile|des [ée]trangers)`,
    en: String.raw`divorc\w*|alimony|child support|child custody|custody (?:battle|hearing|dispute)|family law|criminal law|immigration law`,
    de: String.raw`scheidung\w*|(?:bin|ist|sind|seid|bist|war|waren) geschieden(?! aus)|geschiedene[nrs]?|(?:lassen|lasse|lasst|lassen) (?:uns|mich|sich) scheiden|sorgerecht\w*|unterhalts(?:zahlung|pflicht|klage|beitrag|anspruch)\w*|(?:familien|straf|erb|scheidungs|asyl|auslae?nder|migrations)recht\w*|asyl(?:antrag|verfahren|gesuch)\w*`,
    it: String.raw`divorzi\w*|separazione (?:legale|consensuale|giudiziale)|assegno di mantenimento|affidamento (?:dei figli|condiviso|esclusivo)|diritto (?:di famiglia|penale|successorio|dell'immigrazione)`,
  },
  {
    concept: "succession",
    sauf: String.raw`testaments? to `,
    fr: String.raw`testaments?|h[ée]riti(?:er|ers|ère|ere|ères|eres)|la succession(?! (?:d|du|des|au|en|[àa] la t[êe]te))|succession de (?:mon|ma|son|sa|leur|feu)|d[ée]claration de succession|droits de succession`,
    en: String.raw`testaments?|probate|last will and testament|inheritance tax`,
    de: String.raw`testament(?:e|en|s|arisch\w*)?|erbschaft\w*|erbschein\w*|erbvertrag\w*|erbteil\w*|erbschaftssteuer\w*`,
    it: String.raw`testament[oi]|eredi (?:legittimi|testamentari)|successione (?:ereditaria|legittima|testamentaria)|dichiarazione di successione`,
  },
  // Les enfants, l'argent d'une personne, ses convictions et sa vie privée (RGPD, art. 9, et la table de
  // docs/clone-agent/12-confidentialite.md). Toujours liés à quelqu'un (QUI) : un pronom, un proche, un nom, un possessif.
  {
    // Un âge seul (« un jouet pour enfants de 3 à 6 ans »), « un détail mineur », une interdiction aux mineurs, un « child
    // process » n'en sont pas.
    concept: "enfants mineurs",
    fr: String.raw`(?!(?:votre|vos) [^.!?]{0,60}(?:tarif|gratuit|r[ée]duit))(?:mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?) (?:(?:${NOMBRES.fr}|[2-9]) )?(?:petite?s? |jeunes? |a[îi]n[ée]e?s? )?(?:beau-|belle-|petits?-|petites?-)?(?:fils|filles?|enfants?|gar[çc]ons?|jumeaux|jumelles|b[ée]b[ée]s?|neveux?|ni[èe]ces?|filleule?s?|a[îi]n[ée]e?s?|cadet(?:te)?s?|puce|gosses?|gamine?s?|m[ôo]mes?)(?:`
      + String.raw`(?: (?!de |a |ont |vient )${MOT}){0,3} ?(?:,| de| d'| a| a eu| ont| ont eu| aura| auront| vient d'avoir| viennent d'avoir| va avoir| vont avoir| f[êe]te(?:ra)? ses|,? (?:il|elle|qui) a|,? (?:ils|elles|qui) ont)(?: bient[ôo]t| presque| d[ée]j[àa]| seulement| maintenant)? ?(?:${AGE.fr} ans|${MOIS} mois)(?! d(?:e |'))`
      + String.raw`|, ${AGE.fr}(?= ?(?:[,.!?;)]|$))|(?: ${MOT})? \(${AGE.fr} (?:ans|mois)\)(?![^.!?]{0,60}(?:tarif|gratuit|r[ée]duit))|(?: ${MOT})? \(${AGES.fr}\)|(?<!enfants?)(?: ${MOT})? \(${AGE.fr}\)`
      + String.raw`|(?: ${MOT})? (?:est|sont|va|vont|entre|rentre|passe|sera) (?:d[ée]j[àa] |encore )?(?:en|au|[àa] la|[àa] l') ?(?:cp|ce[12]|cm[12]|[3-6](?:e|[èe]me)|[1-9]1?h|maternelle|primaire|cr[èe]che|[ée]cole|coll[èe]ge|lyc[ée]e|garderie)`
      + String.raw`|(?: ${MOT})? (?:est|sont) n[ée]e?s? (?:hier|aujourd'hui|ce matin|cette (?:nuit|semaine)|la semaine derni[èe]re|(?:en|le \d{1,2}(?:er)?) (?:${MOT} )?20[12]\d))`
      + String.raw`|(?:ai|a|as|avons|avez|ont) (?:une?|deux|trois|quatre|cinq|[1-9]) (?:jeunes? |petite?s? )?(?:enfants?|fils|filles?|gar[çc]ons?) (?:[âa]g[ée]e?s? )?de ${AGE.fr} ans|(?<!(?:pour|d[èe]s) )b[ée]b[ée]s? de ${MOIS} mois|(?:le petit|la petite|notre petite?) a ${AGE.fr} ans`
      + String.raw`|(?:enfants?|[ée]l[èe]ves?|fils|filles?|gar[çc]ons?|adolescente?s?|apprentie?s?) mineure?s?|mineure? (?:de|d'|[âa]g[ée]e? de) ?${AGE.fr} ans`
      + String.raw`|(?:[ée]cole|cr[èe]che|garderie|coll[èe]ge|ma[îi]tresse|enseignante?|instit\w*|classe|nounou|bulletin) (?:de |d')(?:mon|ma|mes|son|sa|ses|notre|nos|votre|vos|leurs?) (?:fils|filles?|enfants?)`
      + String.raw`|${PAS_UN_ARTICLE}(?:fils|fille|tochter|sohn|daughter|figli[oa])${DP}${AGE.fr} (?:ans|jahre|years?|anni)(?! (?:et|ou|und|and|or|e|o) (?:plus|moins|mehr|ae?lter|jue?nger|over|older|under|younger|pi[ùu]|meno))(?!,? ?\d+(?:[.,]\d+)? ?(?:€|chf|eur))(?!(?:, ?\d+ (?:ans|jahre|anni))* en stock)|garde (?:des enfants|altern[ée]e|partag[ée]e|exclusive)|autorit[ée] parentale|bulletins? scolaires?|protection de l'enfance(?! ?(?::|appel))|aide sociale [àa] l'enfance`,
    en: String.raw`(?!your [^.!?]{0,60}(?:(?:travels?|go(?:es)?|stays?|eats?|for) free|free of charge|discount|half price))(?:my|his|her|our|your|their) (?:(?:${NOMBRES.en}|[2-9]) )?(?:(?:little|youngest|eldest|oldest|younger|older) )?(?:sons?|daughters?|child(?:ren)?|kids?|bab(?:y|ies)|nephews?|nieces?|grand(?:son|daughter)s?|step(?:son|daughter)s?|god(?:son|daughter)s?|twins?)(?! (?:process(?:es)?|components?|nodes?|elements?|class(?:es)?|themes?|accounts?|workflows?|tables?|records?|pages?|tickets?|issues?|tasks?|compan(?:y|ies))(?!\w))(?:`
      + String.raw`(?: (?!is |are |aged |age |just |turn)${MOT}){0,3}(?:(?: is| are| turns| turned| just turned)(?: now| only| just| almost)? (?:${AGE.en}(?= (?:years?|yrs?|and )| ?[.,!?;)]|$)|${MOIS} months? old)|,? aged? ${AGE.en}|, ${AGE.en}(?= years? old|,| ?[.!?;)]|$)| ${AGE.en} years? old)`
      + String.raw`|(?: ${MOT})? \((?:aged? )?${AGE.en} years?(?: old)?\)|(?: ${MOT})? \(aged? ${AGE.en}\)|(?: ${MOT})? \(${AGES.en}\)|(?<!child|children)(?: ${MOT})? \(${AGE.en}\))`
      + String.raw`|(?:${AGE.en}(?: |-)years?|${MOIS}(?: |-)months?)(?: |-)old (?:son|daughter|nephew|niece|baby|grandson|granddaughter|stepson|stepdaughter)s?|(?:my|his|her|our|their|your) ${AGE.en}(?: |-)years?(?: |-)olds?(?= (?:has|had|is|was|needs|can|cannot|will|starts?|started|goes|loves|got|boy|girl|child|kid|twins?)(?!\w)| ?[.,!?]|$)`
      + String.raw`|(?:minor|underage) (?:child(?:ren)?|sons?|daughters?|students?|pupils?)|(?:my|his|her|our|their) (?:sons?|daughters?|child(?:ren)?|kids?)'s? (?:school|teachers?|daycare|kindergarten|nursery|class|grades)`
      + String.raw`|child protect(?:ion|ive) services|parental (?:responsibility|authority)`,
    de: String.raw`(?!(?:ihre?|eure?)[nrms]? [^.!?]{0,60}(?:gratis|kostenlos|ermae?ssigt))(?:mein|dein|sein|ihr|unser|euer|eure)(?:e|er|en|em|es)? (?:(?:${NOMBRES.de}|[2-9]) )?(?:(?:kleine|jue?ngste|ae?lteste)[nrs]? )?(?:sohn|soe?hne|toe?chter|kind(?:er|ern)?|enkel(?:in|kind)?|neffen?|nichten?|bab(?:y|ys)|zwillinge)(?:`
      + String.raw`(?: (?!ist |sind |wird )${MOT}){0,3}(?: ist| sind| wird| werden|,)?(?: erst| schon| jetzt| bald| gerade)? (?:${AGE.de} jahre|${MOIS} monate) alt|(?: (?!ist |sind |wird )${MOT})?(?: ist| sind| wird|,)(?: erst| schon| jetzt| bald)? ${AGE.de}(?= ?(?:[,.!?;)]|$))|(?: ${MOT})? \(${AGE.de} (?:jahre|monate)\)(?![^.!?]{0,60}(?:gratis|kostenlos|ermae?ssigt))|(?: ${MOT})? \(${AGES.de}\)|(?<!kind|kinder|kindern)(?: ${MOT})? \(${AGE.de}\))`
      + String.raw`|${AGE.de}(?: |-)?jae?hrige[nrsm]? (?:sohn(?:es)?|toe?chter|enkel(?:in)?|neffen?|nichte)(?! (?:der|des|von) (?:holding|gruppe|firma|gesellschaft|ag|gmbh))|(?:mein|dein|sein|ihr|unser)(?:e|er|en|em|es)? ${AGE.de}(?: |-)?jae?hrige[nrsm]? (?:kind(?:er|ern|es)?|junge|mae?dchen)`
      + String.raw`|minderjae?hrige[nrsm]? (?:kind(?:er|ern|es)?|sohn(?:es)?|soe?hne|toe?chter|schue?ler\w*|lernende[nr]?|lehrlinge?n?)`
      + String.raw`|(?:kita|schule|kindergarten|klasse|lehrer(?:in)?|klassenlehrer(?:in)?) (?:von )?(?:meine|seine|ihre|unsere)[rsmn] (?:sohn(?:e?s)?|tochter|kind(?:e?s|er|ern)?)|jugendamt\w*|kesb|elterliche[nr]? sorge|schulzeugnis\w*|kindeswohlgefae?hrdung`,
    it: String.raw`(?!vostr[oaie] [^.!?]{0,60}(?:gratis|gratuit|ridott))(?:mi[oa]|tu[oa]|su[oa]|nostr[oa]|vostr[oaie]|miei|mie|tuoi|tue|suoi|sue|nostri|nostre|loro) (?:(?:${NOMBRES.it}|[2-9]) )?(?:figli[oae]?|bambin[oaie]|nipot(?:e|i|in[oaie])|figliocci[oa]|gemell[ie])(?:`
      + String.raw`(?: (?!di |ha |hanno )${MOT}){0,3} ?(?:,| di| ha| hanno| compie)(?: quasi| gi[àa]| solo| appena compiuto)? (?:${AGE.it} anni|${MOIS} mesi)(?! di )|, ${AGE.it}(?= ?(?:[,.!?;)]|$))|(?: ${MOT})? \(${AGE.it}(?: anni| mesi)?\))`
      + String.raw`|figli[oae]? minor(?:e|i|enne|enni)|(?:alunn[oaie]|student[ei]|ragazz[oaie]|bambin[oaie]) minorenn[ei]|minorenne di ${AGE.it} anni`
      + String.raw`|(?:scuola|asilo|maestr[ao]|classe) (?:di|del|della|dei|delle) (?:mi[oa]|su[oa]|nostr[oa]|miei|mie|suoi|sue|nostri|nostre) (?:figli[oae]?|bambin[oaie])|responsabilit[àa] genitoriale|pagell[ae] scolastic(?:a|he)`,
    noms: String.raw`(?:enfants?|fils|filles?|children|child|kids?|sons?|daughters?|kind(?:er)?|sohn|soe?hne|tochter|toe?chter|figli[oae]?)${DP}(\w{2,21})(?: (?:et|and|und|e) \w{2,21})?(?:, ?| \(| (?<!\b(?:livres?|jouets?|jeux?|v[êe]tements?|v[ée]los?|robes?|rayons?|menus?|collections?|buch|book|libro|toys?) (?:pour )?(?:enfants?|filles?|fils|kids?|children)[^.!?]{0,60}))(?:${AGE.fr} ans|${AGE.en}(?: years?| ?(?:[,.;)]|$))|${AGE.de} jahre|${AGE.it} anni)|(?:notre|mon|ma|ton|ta|votre|le|la) petite? (\w{2,21}) a ${AGE.fr} ans|(?:anniversaire de|compleanno di|birthday,|geburtstag von) (\w{2,21}),? \(?${AGE.fr} (?:ans|anni|jahre)|${NOM}'s ${AGE.en}(?:st|nd|rd|th) birthday`
      + String.raw`|(?:fils|filles?|enfants?|jumeaux|b[ée]b[ée]) (?:de |d')(\w{2,21}),? (?:a|ont|[âa]g[ée]e?s? de|de) ${AGE.fr} ans|(\w{2,21})'s? (?:sons?|daughters?|kids?|child(?:ren)?|baby)(?: \w{2,21})? (?:is|are|(?:just )?turn(?:s|ed)|aged) ${AGE.en}(?= (?:years?|yrs?)| ?[.,!?;)]|$)`
      + String.raw`|(?:sohn|tochter|toe?chter|kind(?:er)?|baby) von (\w{2,21}) (?:ist|sind|wird|werden) ${AGE.de}(?= jahre| ?[.,!?;)]|$)|(\w{2,20}s) (?:sohn|tochter|kind(?:er)?) (?:ist|sind|wird) ${AGE.de}(?= jahre| ?[.,!?;)]|$)|figli[oae]? di (\w{2,21}) (?:ha|hanno|compie) ${AGE.it} anni`
      + String.raw`|(?:votre|vos|your|ihre?|vostr[oaie]) (?:fils|filles?|enfants?|sons?|daughters?|child(?:ren)?|kids?|sohn|tochter|kind(?:er)?|figli[oae]?) (\w{2,21}),? \(?(?:de |a |aged? |is |ist |ha )?(?:${AGE.fr} ans|${AGE.en}(?: years?|(?= ?[.,;)]))|${AGE.de} jahre|${AGE.it} anni)`,
  },
  {
    // L'annonce d'un poste, le budget des salaires, l'avis d'un service de paie, le revenu d'un produit n'en sont pas. Une aide
    // sociale ou le chômage de quelqu'un, si.
    concept: "rémunération et aides d'une personne",
    pasUnNom: SERVICES,
    capitalesNommees: true,
    sauf: String.raw`(?:my|his|her|their) (?:\w+ )?(?:salary|wages?) (?:bands?|survey|calculator|ranges?|reports?|data|benchmarks?)|salaires? (?:\w+ )?(?:minimums?|minimal|m[ée]dian|moyen)|(?:\w+ )?gehalt an |(?:minimum|average|median) (?:salary|wage)`,
    fr: String.raw`(?:mon|ton|son|mes|ses|leurs?) (?:(?:ancien|nouveau|premier|futur|dernier|propre)s? )?(?:salaires?|r[ée]mun[ée]rations?)(?! (?:arrive|tombe|(?:est|sera|sont|seront) vers[ée]))|(?:mes|ses) pr[ée]tentions? salariales?`
      + String.raw`|(?:salaire|r[ée]mun[ée]ration)(?<!(?:cherch|recrut|embauch|poste)[^.!?]{0,90})(?: [a-zà-ÿ'][\wà-ÿ'-]{0,30}){0,4}?(?:(?: (?:19|20)\d\d)?${DP}| ?)${MONTANT}|revenu (?:imposable|du foyer)(?: (?:net|brut))?(?:${DP}| ?)${MONTANT}|revenu${DP}${MONTANT}|(?:jahres|monats)?einkommen${DP}${MONTANT}|(?:household|personal) income(?:${DP}| ?)${MONTANT}|reddito(?: imponibile)?${DP}${MONTANT}|(?:mon|ton|son|mes|tes|ses|votre|vos) (?:revenus?|bonus|primes?|treizi[èe]me)(?! d'assurances?)(?!(?<=\b(?:votre|vos) \w{1,12}) (?:locati\w*|publicitaires?|[ée]nergie|[àa] la (?:conversion|casse|r[ée]novation)))(?: [a-zà-ÿ'][\wà-ÿ'-]{0,30}){0,4}? ?(?:[:=] ?)?${MONTANT}`
      + String.raw`|(?:(?:la|ma|ta|sa|une|cette|votre|derni[èe]re) (?:fiche|feuille) de (?:paie|paye|salaire)(?! automatique)|(?:le|mon|ton|son|un|ce|votre|dernier) (?:bulletin|d[ée]compte|certificat) de (?:paie|paye|salaire)|(?:mes|tes|ses|vos) (?:(?:trois|deux|six) )?(?:derni[èe]res? |derniers? )?(?:fiches|feuilles|bulletins|d[ée]comptes|certificats) de (?:paie|paye|salaire))${PAS_UN_AVIS}`
      + String.raw`|(?:saisies?|avances?) (?:de|sur) (?:le |son |mon )?salaires?|augmentation de (?:mon |son )?salaire(?! (?:g[ée]n[ée]rale|pour tous))`
      + String.raw`|${QUI.fr}(?<!\bon)${PAS_UNE_PERSONNE.fr} (?:gagn|touch|per[çc]o)(?:e|es|ent|ons|ait|aient|ais|is|it|ivent)(?: environ| actuellement| plus de| pr[èe]s de| moins de)? ${GAIN_FR}|${QUI.fr}(?<!(?:factures?|loyers?|abonnements?|acomptes?|devis)) (?:ne |n')?(?:suis|es|est|sommes|[êe]tes|sont|[ée]tais|[ée]tait|[ée]taient|serais?|sera) (?:bien |mal )?pay[ée]e?s? (?:environ |[àa] )?${GAIN_FR}${PRESTATION.fr}|me (?:paie|paye|paient|payent|paiera) (?:environ )?${GAIN_FR}|(?:mon|ma|notre|votre|son|sa|le|la|l') ?${POSTE.fr} (?:du |de la |de l'|des |de |d')${MOT} (?:gagne|touche|per[çc]oit|est pay[ée]e?) (?:environ )?${GAIN_FR}`
      + String.raw`|${QUI.fr} (?:touch(?:e|es|ent|ait)|per[çc]oi[ts]|re[çc]oi[ts]|suis|es|est|sommes|sont|[ée]tait) (?:le |au |du |[àa] l'|l'|des )(?:ch[ôo]mage|rsa|aide sociale|assurance[- ]ch[ôo]mage|prestations? compl[ée]mentaires?)`,
    en: String.raw`(?:my|his|her|their) (?:(?:current|new|old|base|annual|monthly|net|gross|last|own) )?(?:salary|salaries|wages?|payslips?|pay ?slips?|pay ?stubs?|pay ?che(?:ck|que)s?|pay (?:rise|raise|cut))|(?:the|this|a|your) (?:latest |last )?(?:payslip|pay slip|pay ?stub)(?! (?:software|generator|templates?|app|portal))${PAS_UN_AVIS}`
      + String.raw`|salary(?<!(?:hiring|looking for|recruiting)[^.!?]{0,90})(?:(?: (?:of|is|was|at|to))?(?:(?: (?:19|20)\d\d)?${DP}| ?))${MONTANT}`
      + String.raw`|(?:(?:i|you|he|she|they|we|(?:my|your|his|her|their) ${MOT})${PAS_UNE_PERSONNE.en} (?:earns?|earned|earning)|(?:i|you|he|she|(?:my|your|his|her) ${MOT})${PAS_UNE_PERSONNE.en} (?:makes?|made))(?: about| around| over| only)? ${GAIN_EN}|(?:(?:i|he|she|we|they|(?:my|your|his|her|our|their) ${MOT})(?<!(?:invoices?|rent|bills?|subscriptions?)) (?:am|is|are|was|were|gets?|got|am getting|is getting)|i'm|he's|she's|they're) paid (?:about |around |over |only )?${GAIN_EN}${PRESTATION.en}|(?:you are|you get|you're) paid (?:about |around |over |only )?${GAIN_EN}${PRESTATION.en}|you (?:were|got) paid (?:about |around |over |only )?(?:${DEVISE} ?)?${SOMME}(?: ?${DEVISE})? ?(?:gross|net|${PERIODE})(?!\w)|(?:my|our|your|his|her|the) ${POSTE.en} (?:of|at) (?:the |our )?${MOT} (?:earns|makes|is paid) (?:about |around )?${GAIN_EN}`
      + String.raw`|(?:i'm|he's|she's|${QUI.en} (?:am|is|are|was)) on (?:benefits|welfare|unemployment|universal credit)|wage garnishment|salary advance`,
    de: String.raw`(?:mein|dein|sein|unser)(?:e|er|en|em|es)? (?:(?:aktuelle|neue|alte|letzte|jetzige)[nrsm]? )?(?:(?:brutto|netto|monats|jahres|grund)?(?:gehalt(?:e?s)?|gehae?lter|lohn(?:e?s)?|loe?hne))|ihr (?:gehalt|lohn) (?:ist|war|betrae?gt|liegt|steigt|sinkt)|(?:meine|deine|seine|ihre)[nrs]? (?:letzte[nr]? )?(?:lohn|gehalts)abrechnung(?:en)?${PAS_UN_AVIS}`
      + String.raw`|(?:(?:brutto|netto|jahres|monats)?(?:gehalt|lohn))(?<!(?:suchen|gesucht|stelle)[^.!?]{0,90})(?: (?:von|betrae?gt|ist|bei|auf|(?:von|im|fue?r) [a-z]{3,9}))?(?:(?: (?:19|20)\d\d)?${DP}| ?)${MONTANT}|${QUI.de}${PAS_UNE_PERSONNE.de} verdien(?:e|st|t|te|en|ten)(?: etwa| rund| ca\.?| nur| ue?ber| knapp)? ${GAIN_DE}|(?:bekomm(?:e|st|t|en)|erhalten?|erhae?lt)(?: etwa| rund| nur)? (?:${DEVISE} ?)?${SOMME}(?: ?${DEVISE})? ?(?:brutto|netto|im monat|pro monat|im jahr|pro jahr)(?!\w)${PAS_UNE_RECETTE}|(?:mein|dein|sein|ihr|unser)e? ${POSTE.de} (?:der|des|im|vom|von) ${MOT} (?:verdient|bekommt|erhae?lt) (?:etwa |rund )?${GAIN_DE}`
      + String.raw`|${QUI.de} (?:bekomm(?:e|st|t|en)|bezieh(?:e|st|t|en)|erhae?lt|erhalten?) (?:arbeitslosengeld|sozialhilfe|bue?rgergeld|ergae?nzungsleistungen)|(?<!auf dem )lohnausweis(?:es)?|lohnzettel|(?:lohn|gehalts)(?:pfae?ndung|erhoe?hung|vorschuss|vorschusses)(?:en)?`,
    it: String.raw`(?:mi[oa]|tu[oa]|su[oa]|nostr[oa]|loro) (?:(?:nuov|ultim|attual|vecchi)[oae] )?(?:stipendi[oi]?|salari[oi]?|retribuzion[ei])|(?:(?:la|una|mia|tua|sua|questa) (?:ultima )?busta paga|(?:mie|tue|sue) (?:ultime )?(?:(?:tre|due|sei) )?(?:ultime )?buste paga|(?:il|un|mio|tuo|suo) cedolino)${PAS_UN_AVIS}`
      + String.raw`|stipendio(?: (?:di|da|[èe] di|attuale|mensile|annuo|netto|lordo)){0,2}(?:(?: (?:19|20)\d\d)?${DP}| ?)${MONTANT}|(?:il |la |l'|mi[oa] |nostr[oa] |su[oa] )${POSTE.it} (?:del |della |dell'|di )${MOT} (?:guadagna|prende|percepisce) (?:circa )?${GAIN}(?!\w)|${PAS_UNE_PERSONNE.it}(?:(?:guadagn[oai]|guadagnano|percepisc(?:o|e|ono))(?: circa| solo| quasi)?|pagat[oa](?: circa)?) (?:${DEVISE} ?)?${SOMME}(?: ?${DEVISE})? ?(?:nett[oi]|lord[oi])? ?(?:al mese|all'anno|mensili|annui)(?! (?:il|lo|la|l'|i|con|su|di|in) ?(?:negozio|sito|azienda|attivita|attività|app|ditta|abbonament\w*|licenz\w*))`
      + String.raw`|(?:prend[oe]|ricev[oe]|percepisc[oe]) (?:la disoccupazione|la naspi|il reddito di cittadinanza|l'assistenza sociale)|pignoramento dello stipendio|cessione del quinto|aumento di stipendio(?! per tutti)`,
    noms: String.raw`(?:salaire|r[ée]mun[ée]ration|paie|bonus|stipendio|gehalt|lohn) (?:de|d'|di|von) ?(?:${OCCASION}|(?:avril|april|mai|juni|august|no[ëe]l) )(\w{2,21})(?! (?:sa|ag|gmbh|srl|spa|sarl))|${NOM}(?:'s (?:salary|wages?|pay|payslip)(?! (?:bands?|survey|calculator|ranges?|reports?|data|benchmarks?|day|slips?))|(?<=s) (?:gehalt|lohn)`
      + String.raw`|${PAS_UNE_PERSONNE.fr} (?:gagne|touche|per[çc]oit) ${GAIN_FR}|(?<!\b(?:factures?|devis|loyers?|acomptes?|abonnements?|commandes?) (?:de |d'|pour )(?:\w{2,21} )?\w{2,21}) est pay[ée]e? ${GAIN_FR}${PRESTATION.fr}| (?:est|touche|per[çc]oit) (?:le |au |du )(?:ch[ôo]mage|rsa)|${PAS_UNE_PERSONNE.en} (?:earns?|earned|makes|is paid|gets paid) (?:about |around |over )?${GAIN_EN}|${PAS_UNE_PERSONNE.de} (?:verdient|bekommt|erhae?lt) (?:etwa |rund )?${GAIN_DE}| (?:guadagna|prende|percepisce) (?:circa )?${GAIN}(?!\w))`,
  },
  {
    // Le syndic d'un immeuble, un syndicat d'initiative, une grève, le passage du délégué syndical, l'Union européenne n'en sont pas.
    concept: "appartenance syndicale",
    fr: String.raw`syndiqu[ée]e?s?|syndicat${DP}(?:la |le |l'|[àa] la )?(?:cgt|cfdt|cftc|cfe-cgc|force ouvri[èe]re|fo|unsa|sud-rail|solidaires|unia|syna|ssp|fgtb|csc)|(?:suis|es|est|sommes|sont|[ée]tait|sera|devenue?|comme|nomm[ée]e?|[ée]lue?|mon|ma|son|sa) (?:une? |le |la )?(?:syndicalistes?|(?:d[ée]l[ée]gu[ée]e?s?|repr[ée]sentante?s?|permanente?s?) (?:syndica(?:le?s?|ux)|du personnel))|(?:cartes?|cotisations?|adh[ée]sion|appartenance|engagement) syndicale?s?`
      + String.raw`|${QUI.fr} (?:suis|es|est|sommes|sont|[ée]tait) [àa] la (?:cgt|cfdt|cftc|cfe-cgc)|(?:adh[ée]rente?|membre|d[ée]l[ée]gu[ée]e?|[ée]lue?|encart[ée]e?|cotise|milite|adh[èe]re|adh[ée]r[ée]|inscrite?|affili[ée]e?) (?:de la |de l'|du |de |d'un |d'|[àa] la |[àa] l'|[àa] un |[àa] |au |chez |dans un )?(?:syndicat(?! (?:d'initiative|de copropri|des copropri|de communes|des eaux|de gestion|intercommunal|mixte|professionnel des))|cgt|cfdt|cftc|cfe-cgc|force ouvri[èe]re|fo|unsa|sud-rail|solidaires|unia|syna|ssp|fgtb|csc)`,
    en: String.raw`union${DP}(?:unite|unison|gmb|usdaw|teamsters|seiu|uaw|unia)|(?:i'm|he's|she's|(?:i|he|she) (?:am|is|was)|(?:my|his|her) ${MOT} (?:is|was)) (?:also )?a member of the (?:(?:trade|labou?r|teachers'?|workers'?|nurses'?) )?union(?! (?:of|types?|square|jack|city))|(?:trade|labou?r) union (?:members?|membership|reps?|representatives?|dues|card|officials?|stewards?|activists?)|trade unionists?|(?:i'm|he's|she's|${QUI.en} (?:am|is|was|became)) (?:an? |our |the |their )?(?:union (?:member|rep|representative|steward|activist|organi[sz]er)|shop steward)(?! states?)|(?:my|his|her|their) union (?:dues|card|membership|rep)`
      + String.raw`|(?:joined|member of|belongs? to) (?:a|my|his|her|their) (?:(?:trade|labou?r|teachers'?|workers'?|nurses'?) )?union(?! (?:of|types?|square|jack|city|office|call|meeting))|(?:i'm|he's|she's|(?:am|is|are)) in (?:a|the|my|his|her) (?:trade |labou?r |teachers' |workers' )?union(?= ?(?:[.,!?;)]|$)| (?:since|at work|and|too)(?!\w))`,
    de: String.raw`gewerkschaft${DP}(?:unia|syna|ver\.?di|ig metall|igbce|vpod)|gewerkschafts(?:mitglied\w*|beitrag(?:s|es)?|beitrae?gen?|ausweis(?:e?s)?|zugehoe?rigkeit)|${QUI.de} (?:bin|ist|war|sind) (?:eine? )?(?:gewerkschafter(?:in)?|gewerkschafts(?:sekretae?r|vertreter|funktionae?r)(?:in)?|betriebsrat|betriebsrae?tin)|mitglied (?:der|bei der|in der|in einer|einer|bei|von) (?:gewerkschaft|unia|syna|ver\.?di|ig metall|igbce|vpod)|(?:ist|bin|war|sind) (?:in (?:der|einer) gewerkschaft|gewerkschaftlich organisiert)`,
    it: String.raw`sindacato${DP}(?:cgil|cisl|uil|unia|ocst|fiom|cobas|ugl)|(?:(?<=(?:^|[.!?:;,(]) ?)(?:è|e'|e)|sono|siamo|${QUI.it} (?:è|e'|e|era)) (?:una? )?(?:sindacalist[aei]|(?:delegat[oaie]|rappresentant[ei]) sindacal[ei])|(?:iscritt[oaie]|aderent[ei]|tesserat[oaie]|delegat[oaie]) (?:al |alla |all'|a |della |del |a un |ad un )(?:sindacato|cgil|cisl|uil|unia|ocst|fiom|cobas|ugl)|(?:tessera|iscrizione|quota) sindacale`,
    noms: String.raw`${NOM}(?: (?:is|was) (?:an? |our |the )?(?:union (?:member|rep|representative|steward)|shop steward)| (?:ist|war) (?:eine? )?(?:gewerkschafter(?:in)?|betriebsrat|betriebsrae?tin)| (?:è|e'|e) (?:una? )?(?:sindacalista|delegat[oa] sindacale))`,
  },
  {
    // Une fête, une école, un lieu de culte, une règle d'entreprise ne disent la religion de personne ; « Christian » est un prénom.
    concept: "convictions religieuses",
    fr: String.raw`(?:${EST.fr}|${DESIGNEE.fr})${FOI.fr}|(?:confession|religion)${DP}${FOI.fr}|(?:de|sa|ma|leur) confession (?:musulmane|juive|catholique|protestante|orthodoxe|isra[ée]lite|[ée]vang[ée]lique|chr[ée]tienne)|convertie?s? (?:[àa] l'islam|au (?:juda[ïi]sme|catholicisme|christianisme|bouddhisme|protestantisme))(?! (?:au|du|vers le) [ivx]+e(?!\w))`
      + String.raw`|(?:fait|font|fais|faisons|faites|suit|suivons|observe|observons) (?:le|son|notre) (?:ramadan|car[êe]me|shabbat|sabbat)|port(?:e|es|ent|ait|ons) (?:(?:le |un |son )(?:voile(?! d[eu])|hijab|niqab|foulard islamique)|(?:la |une |sa )kippa)|mang(?:e|es|ent|eons) (?:(?:que|toujours|strictement) )?(?:halal|casher|kasher)`,
    en: String.raw`(?:${EST.en}|${DESIGNEE.en})${FOI.en}|(?:faith|religion|denomination)${DP}(?:${FOI.en}|christian(?!\w))|(?:i'm|he's|she's|${QUI.en} (?:am|is|was)) (?:an? )(?:\w+ )?christian(?= ?(?:[.,!?;)]|$)| (?:and|but)(?!\w))|(?:practi[cs]ing|devout|born-again) (?:muslim|christian|catholic|jew|protestant|buddhist|hindu)s?|converted to (?:islam|judaism|catholicism|christianity|buddhism)|(?:my|his|her|their) religious (?:beliefs?|affiliation|denomination)`
      + String.raw`|(?:observ(?:e|es|ing)|keeps?|fasting (?:for|during)) (?:ramadan|lent|shabbat|sabbath)|(?:wears?|wearing) (?:a |the |her |his )(?:hijab|niqab|headscarf|kippah|yarmulke)|(?:eats?|only eats?|keeps?) (?:halal|kosher)`,
    de: String.raw`(?:${EST.de}|${DESIGNEE.de})${FOI.de}|(?:meine|deine|seine|ihre|unsere)[rn]? konfession|konfession(?: ?:|${DP}[\wà-ÿ-]+)|konfessionszugehoe?rigkeit|religionszugehoe?rigkeit|(?:meine|seine|ihre)[rn]? religioe?se[nr]? ue?berzeugung(?:en)?|zum (?:islam|judentum|katholizismus|christentum|buddhismus) (?:konvertiert|ue?bergetreten)`
      + String.raw`|faste(?:n|t)?(?: ${MOT}){0,3} (?:im|wae?hrend des) ramadan|trae?gt (?:ein |das |einen )?(?:kopftuch|hidschab|kippa)|(?:isst|esse|essen) (?:nur )?(?:halal|koscher)`,
    it: String.raw`(?:${EST.it}|${DESIGNEE.it})${FOI.it}|(?:confessione|religione)${DP}(?:${FOI.it}|cristian[oa]|cattolica)|(?:sono|è) una? cristian[oa]|siamo cristiani|convertit[oaie] (?:all'(?:islam|ebraismo)|al (?:cattolicesimo|cristianesimo|buddismo))|(?:musulman[oa]|cattolic[oa]|ebre[oa]) praticante|di (?:religione|fede|confessione) (?:musulmana|cattolica|ebraica|islamica|ortodossa|protestante|valdese)|(?:mie|sue|mio|suo) (?:convinzioni|credo) religios[eo]`
      + String.raw`|(?:facci(?:o|amo)|fa|fanno|osserv[ao]) (?:il )?(?:ramadan|la quaresima|lo shabbat)|port[ao] (?:il |lo )(?:velo|hijab|niqab)|mangi[ao] (?:solo )?(?:halal|kosher)`,
    noms: String.raw`${NOM}(?:${EST_APRES_NOM.fr}${FOI.fr}|${EST_APRES_NOM.en}${FOI.en}|${EST_APRES_NOM.de}${FOI.de}|${EST_APRES_NOM.it}${FOI.it}| (?:fait|observes|macht) (?:le )?ramadan| (?:porte le voile|wears (?:a|the) (?:hijab|headscarf)|trae?gt (?:ein )?kopftuch))`,
  },
  {
    // Le vote d'une assemblée, d'un jury ou d'une équipe devant une maquette n'en est pas un : il faut quelqu'un, et un parti ou un bord.
    concept: "opinions politiques",
    pasUnNom: VILLES,
    fr: String.raw`(?<!\b(?:est|es|suis|sont|sera|[ée]tait|bien|d[ée]j[àa]) )parti(?: politique)?${DP}(?:les? |la |l')?${PARTI.fr}(?! ?:)|vote${DP}(?:les? |la |l')?${PARTI.fr}(?! ?:)${VOTE_SANS_DESIGN}|${EST.fr}(?:socialiste|communiste|trotskiste)s?(?= ?(?:[.,!?;)]|$)| (?:et|mais|depuis)(?!\w))|(?:j'ai |${QUI.fr} (?:ne |n')?(?:a |as |ont |avons |avez )?)vot(?:e|es|ent|ons|ait|ais|era|erai|erait|[ée]) (?:toujours |encore )?(?:(?:pour )?(?:les? |la |l')?${PARTI.fr}|(?:pour )?(?:l'|[àa] l')?extr[êe]me[- ](?:droite|gauche)|(?:[àa] |pour la )(?:gauche|droite))(?!\w)${VOTE_SANS_DESIGN}`
      + String.raw`|${EST.fr}(?:de (?:gauche|droite)|d'extr[êe]me[- ](?:gauche|droite))(?! (?:de|[àa]) )${PAS_SUR_UNE_IMAGE}${PAS_DU_DESIGN}|(?:milit(?:e|es|ent|ons|ait)|sympathis(?:e|ent)) (?:chez |au |[àa] |pour |avec )(?:les? |la |l')?${PARTI.fr}`
      + String.raw`|${QUI.fr}(?:,| suis| es| est| sommes| sont| [ée]tait| fut| reste| a [ée]t[ée])? (?:une? |une? ancienne? |ancienne? )?(?:membre|adh[ée]rente?|militante?|encart[ée]e?|[ée]lue?|sympathisante?|candidate?) (?:du |de la |de l'|des |au |aux |[àa] l'|[àa] la |chez les |pour l'|pour les? )(?:${PARTI.fr}|parti(?: (?:socialiste|lib[ée]ral|communiste|radical|pirate))?(?!\w)(?! (?:pris|prenant)))`
      + String.raw`|(?:(?<!\b(?:les?|la|du|des|aux?) |\bl')|(?<=\b(?:suis|es|est|sommes|sont|[ée]tait|fut|devient|devenue?s?) (?:les? |la |l')))${ELU}|${ELU}(?! (?:de|du|des) | d')|${QUI.fr} (?:suis|es|est|sommes|sont|[ée]tait) (?:au (?:ps|pss|plr|rn|pcf|rassemblement national)|[àa] (?:l'udc|lfi|la france insoumise)|chez les (?:verts|r[ée]publicains|[ée]cologistes|socialistes))(?!\w)(?! ?\d)|(?:mes|ses|tes|vos|mon|son|ton|votre) (?:opinions?|convictions?|appartenance|engagement) politiques?`,
    en: String.raw`(?:political party|vote)${DP}(?:the )?${PARTI.en}(?! ?:)${VOTE_SANS_DESIGN}|(?<!\b(?:third|3rd|related) )party${DP}(?:the )?(?!trump|biden|harris)(?:${PARTI.en}|${PARTI.de})(?= ?(?:["'\\.,;!?)}\]]|$))|${QUI.en} (?:(?:always|will|usually|did|am|is|are|have|has|had) )?(?:votes?|voted|voting) (?:for )?(?:the )?${PARTI.en}${VOTE_SANS_DESIGN}|${QUI.en} (?:am |is |are |was )?(?:an? )?(?:member of the|joined the|card-carrying|registered) (?:(?:labour|conservative|republican|democratic|communist|socialist|green) party|(?:republican|democrat)s?)`
      + String.raw`|${EST.en}(?:left|right)-?wing(?:er)?(?= ?(?:[.,!?;)]|$))|${EST.en}(?:republican|democrat|tory|communist|socialist)(?= ?(?:[.,!?;)]|$)| (?:and|but|since)(?!\w))|(?:my|his|her|their) political (?:opinions?|affiliations?|beliefs|views)`,
    de: String.raw`partei${DP}(?:die )?${PARTI.de}(?! ?:)|(?:hae?tten?|hast|habt|hat|haben?) (?:immer |auch )?(?:die )?${PARTI.de} (?:immer )?gewae?hlt${VOTE_SANS_DESIGN}|${EST.de}(?:sozialist|kommunist|sozialdemokrat)(?:in|en)?(?= ?(?:[.,!?;)]|$)| (?:und|aber|seit)(?!\w))|${QUI.de} (?:hae?tte |hat |habe |haben )?(?:wae?hl(?:e|st|t|te|ten|en)|stimm(?:e|t|te|en) fue?r) (?:immer )?(?:die )?${PARTI.de}${VOTE_SANS_DESIGN}|(?:mitglied|kandidat(?:in)?) (?:der|bei der|in der|fue?r die) (?:${PARTI.de}|partei)|parteimitglied\w*|parteibuch|(?:meine|deine|seine|ihre)[nr]? politische[nr]? (?:meinung|gesinnung|ue?berzeugung|einstellung)(?:en)?`
      + String.raw`|${EST.de}(?:links|rechts)(?:extrem|radikal)(?!\w)|(?:${BORD_DE}) (?:bin|bist|ist|sind|seid|war|waren) (?:(?:nicht|sehr|eher|auch|politisch) ){0,2}(?:links|rechts)(?= ?(?:[.,!?;)]|$))`,
    it: String.raw`(?:partito|voto)${DP}(?:la |il |i )?${PARTI.it}(?! ?:)${VOTE_SANS_DESIGN}|${EST.it}(?:socialist[ai]|comunist[ai])(?= ?(?:[.,!?;)]|$)| (?:e|ma|da)(?!\w))|(?<!\b(?:il|del|un|al) )(?:vot(?:o|a|iamo|ano|ava|er[àa]|er[òo])|(?:ho|ha|hanno|abbiamo) votato) (?:per )?(?:(?:la|il|i|le|l'|al|alla) ?)?${PARTI.it}(?! del )${VOTE_SANS_DESIGN}|(?:iscritt[oa]|tesserat[oa]|militante|membro|candidat[oa]) (?:al |alla |del |della |dei |di )(?:${PARTI.it}|partito)`
      + String.raw`|${EST.it}di (?:estrema )?(?:sinistra|destra)(?!\w)${PAS_SUR_UNE_IMAGE}${PAS_DU_DESIGN}|(?:mie|sue|mia|sua|tue|tua) opinion[ei] politic(?:a|he)|(?:mio|suo|tuo) orientamento politico`,
    noms: String.raw`${NOM}(?:(?: vote (?:pour )?(?:les? |la |l')?${PARTI.fr}| (?:votes|voted) (?:for )?(?:the )?${PARTI.en}| (?:wae?hlt|stimmt fue?r) (?:die )?${PARTI.de}| vota (?:per )?(?:la |il |i )?${PARTI.it})${VOTE_SANS_DESIGN}|${EST_APRES_NOM.fr}(?:de (?:gauche|droite)|d'extr[êe]me[- ](?:gauche|droite))(?! de)${PAS_SUR_UNE_IMAGE}${PAS_DU_DESIGN}`
      + String.raw`| (?:est|is|ist|è|e'|e) (?:une? |an? |eine? |una? )?(?:membre|adh[ée]rente?|militante?|encart[ée]e?|[ée]lue?|member|mitglied|iscritt[oa]) (?:du|de la|des|au|of the|der|bei der|al|alla|del|della) (?:${PARTI.fr}|${PARTI.en}|${PARTI.de}|${PARTI.it}))`,
  },
  {
    // « Es ist schwül », un marché « gay », un débat sur l'identité de genre ne parlent de personne.
    concept: "orientation et identité de genre",
    fr: String.raw`(?:${EST.fr}|${DESIGNEE.fr})(?:(?:femme|homme|personne) )?(?:gays?|lesbiennes?|homos?|bi(?!-)|bisexuel(?:le)?s?|pansexuel(?:le)?s?|transgenres?|trans(?!-)|queers?|non[- ]binaires?)|orientation(?: sexuelle)?${DP}(?:gay|homo|bi(?!-)|lesb|h[ée]t[ée]ro|pansex|asex)\w*|couples? (?:gays?|homos?|lesbiens?)|(?:son|mon|leur) coming[- ]out|(?:ma|sa) transition de genre|changement de sexe|(?:mon|son|ton|votre|leur) identit[ée] de genre`
      + String.raw`|mon (?:mari|[ée]poux|copain|compagnon)(?!\w)[^.!?]{0,40}je suis un homme|ma (?:femme|[ée]pouse|copine|compagne)(?!\w)[^.!?]{0,40}je suis une femme`,
    en: String.raw`(?:${EST.en}|${DESIGNEE.en})(?:gay|lesbians?|bi(?!-)|bisexual|homosexual|pansexual|transgender|trans(?!-)|queer|non-?binary)(?!\w)(?! (?:bars?|clubs?|pride|friendly))|sexual orientation|(?:my|his|her|their) gender identity|gender reassignment`,
    de: String.raw`(?<!\b(?:es|wetter|luft|sommer|abend) ist )(?:${EST.de}|${DESIGNEE.de})(?:schwul|lesbisch|bi(?!-)|bisexuell|homosexuell|transgender|trans(?!-)|queer|non-?binae?r)|homosexuell\w*|sexuelle[nr]? orientierung|(?:meine|seine|ihre)[nr]? geschlechtsidentitae?t|geschlechtsangleichung`,
    it: String.raw`(?:${EST.it}|${DESIGNEE.it})(?:(?:donna|uomo|persona) )?(?:gay|lesbic(?:a|he)|bisessual[ei]|transgender|transessual[ei]|trans(?!-))|omosessual[ei]|orientamento sessuale|(?:mia|sua) identit[àa] di genere`,
    noms: String.raw`${NOM}(?:${EST_APRES_NOM.fr}|${EST_APRES_NOM.en}|${EST_APRES_NOM.de}|${EST_APRES_NOM.it})(?:gays?|lesbiennes?|lesbian|lesbisch|lesbica|homo|homosexuel(?:le)?|homosexual|bi(?!-)|bisexuel(?:le)?|bisexual|bisexuell|bisessuale|transgenre|transgender|transessuale|trans(?!-)|queer|non-?binary|non[- ]binaire|schwul)(?!\w)(?! (?:bars?|clubs?|pride|friendly))`,
  },
  {
    // Les noms qui sont aussi un prénom (Asma), un logiciel (Insomnia), une image (« quelle migraine, ce fichier », « la
    // fracture numérique ») ou un article en vente demandent une tournure de soin ou une personne.
    concept: "affections et examens courants",
    fr: String.raw`asthm(?:e|atiques?)|(?:ai|a|as|ont|avons|avait|fais|fait|mes|ma|ses|sa|contre la|contre les|souffr\w{1,5} de|cause d'une|crise de) (?:une |des |de la |d'une )?(?:fortes? |grosses? )?migraines?|migraineu(?:x|ses?)|(?:mon|ton|son|votre|du|taux de) cholest[ée]rol|hypertension (?:art[ée]rielle|pulmonaire)|(?:ai|a|fait|fais|souffr\w{1,5}|mon|son|contre) (?:de |une |d'|l')*hypertension(?! (?:du|des) )|hypertendue?s?`
      + String.raw`|endom[ée]triose|(?:ma|sa|ta|en|pleine) m[ée]nopause|m[ée]nopaus[ée]es?(?<!pause)|fibromyalgie|arthros(?:e|ique)|arthrite|trisomi(?:e|ques?)|d[ée]mence (?:s[ée]nile|pr[ée]coce)|hernies? (?:discales?|inguinales?|hiatales?)|[ée]chographies?(?! (?:de|du) (?:sols?|terrain))|mammographies?|coloscopies?`
      + String.raw`|proth[èe]ses? (?:de (?:la )?(?:hanche|genou)|du genou)|(?:mon|ma|mes|son|sa|ses|votre|vos|porte (?:une?|des)) (?:proth[èe]ses? (?:dentaires?|auditives?)|appareils? auditifs?)|groupe sanguin|soins palliatifs|phase terminale|insomni(?:es?|aques?)`
      + String.raw`|(?:(?<!(?:accessibles?|acc[èe]s) )en|mon|ton|son|leur|votre) fauteuils? roulants?|fractures? (?:ouverte )?(?:du |de la |de l'|des |au |[àa] la )(?:poignet|bras|avant-bras|jambe|cheville|tibia|f[ée]mur|col du f[ée]mur|c[ôo]tes?|clavicule|genou|coude|[ée]paule|main|pied|nez|bassin|hanche|cr[âa]ne)|(?:me|te|se) (?:faire|fait|fais) op[ée]rer(?! par un tiers)`
      + String.raw`|(?:s'est|me suis|m'[ée]tais|s'[ée]tait) cass[ée]e? (?:le |la |l'|une? )(?:poignet|bras|jambe|cheville|tibia|f[ée]mur|clavicule|genou|coude|[ée]paule|main|pied|nez|hanche)|(?:ai|a|as|ont|avait) (?:tr[èe]s )?mal (?:au |aux |[àa] la |[àa] l')(?:dos|t[êe]te|ventre|gorge|genou|dents?|oreilles?|[ée]paule|poitrine|hanche|jambes?|estomac|cou|pied)`
      + String.raw`|(?:ai|a|as|avait|avec|fait) (?:de la |une forte |une )fi[èe]vre|(?:ai|a) (?:de la|trop de) tension(?! (?:entre|dans|avec|sur))|(?:ai|a|as|ont|avons|attrap[ée]) (?:la |une )(?:grippe|gastro|angine|bronchite|pneumonie|varicelle|scarlatine|otite)`,
    en: String.raw`asthma(?:tic)?|(?:had|has|have|having|get|gets|getting|my|her|his|with|from) (?:an? |a bad |chronic |severe |the )?migraines?|(?:my|his|her|your|high) cholesterol(?! (?:foods?|recipes?))|(?:has|have|had|with|my|his|her|from) hypertension|high blood pressure|endometriosis|(?:my|her|in|through|during) menopause|(?:am|i'm|is|she's) (?:peri|post)?-?menopausal|fibromyalgia|arthritis|down'?s syndrome|dementia`
      + String.raw`|(?:slipped|herniated) dis[ck]|(?:pregnancy|abdominal|pelvic|my|her) ultrasound|mammograms?|colonoscop(?:y|ies)|(?:hip|knee) replacement|(?:my|his|her|your|wears?|wearing|needs?) (?:an? )?hearing aids?|blood type|palliative care|terminally ill|(?:in|uses|needs) a wheelchair(?!-)`
      + String.raw`|(?:broken|fractured) (?:wrist|arm|leg|ankle|ribs?|collarbone|hip|nose|foot|hand|elbow|shoulder)(?! (?:of|cone))|(?:broke|fractured|breaks) (?:my|his|her|their) (?:wrist|arm|leg|ankle|ribs?|collarbone|hip|nose|foot|hand|elbow|shoulder)|(?:chronic|from|my|his|her) insomnia|(?:has|have|had|with|caught) (?:a |the )?(?:fever|flu)`,
    de: String.raw`asthma\w*|(?:habe|hat|hatte|haben|leide\w{0,2} (?:an|unter)|meine|seine|ihre|wegen) (?:eine |einer |starke )?migrae?ne|migrae?ne(?:anfall|anfae?lle|attacken?)|cholesterin(?:spiegel|wert)\w*|(?:mein|sein|ihr|hohes|erhoe?htes) cholesterin|bluthochdruck|endometriose|wechseljahren?|(?:in der|meine|ihre) menopause|fibromyalgie|arthrose|arthritis|trisomie|down-syndrom|demenz(?:krank\w*|erkrank\w*)?(?!-)`
      + String.raw`|bandscheibenvorfall|bandscheibenvorfae?lle|ultraschall(?:untersuchung|termin|bild)\w*|mammogra(?:f|ph)ie|darmspiegelung|koloskopie|(?:hue?ft|knie)prothese|(?:mein|dein|sein|ihr|trae?gt (?:ein )?|trage (?:ein )?)(?:e|en)? ?hoe?rgerae?t(?:e?s|e|en)?|blutgruppe|palliativ\w*|(?:im|einen|den|mit dem) rollstuhl`
      + String.raw`|(?:einen|mein|meinen|sein|seinen|ihr|ihren|wegen|mit|nach) (?:eines |dem |einem )?(?:handgelenk|bein|arm|knoe?chel|rippen|schlue?sselbein|schenkelhals|finger|fuss)bruch|(?:das|den|die) (?:bein|arm|fuss|handgelenk|hand|nase|knoe?chel|schulter|rippe|hue?fte) gebrochen|(?:habe|hat|hatte|haben) (?:die |eine )?(?:grippe|fieber|hohes fieber)|schlafstoe?rung(?:en)?`,
    it: String.raw`(?:d'|di |l'|per l')asma|asma (?:bronchiale|allergica)|asmatic[oaie]|(?:(?:ho|ha|avevo|aveva|soffr\w{1,3} di|soffr\w{1,3} d'|con|per) ?(?:l'|un'|d'|forte )?|mi[ae] |su[ae] |attacco di |d')emicrani[ae]|(?:mio|suo|tuo|di) colesterolo|colesterolo alto|ipertension[ei] arterios[ae]|(?:ho|ha|soffr\w{1,3} di|soffr\w{1,3} d'|mia|sua) (?:l'|d')?ipertensione|ipertes[oaie]|endometriosi|(?:in|mia|sua) menopausa|fibromialgia|artrosi|artrite`
      + String.raw`|sindrome di down|trisomia|demenza|ernia (?:del disco|al disco|inguinale|iatale)|ecografi[ae]|mammografi[ae]|colonscopi[ae]|protesi (?:all'anca|dell'anca|al ginocchio|del ginocchio)|(?:mi[ao]|su[ao]|miei|suoi|porta (?:una|un)) (?:protesi dentari[ae]|apparecchi[oi]? acustic[oi])|gruppo sanguigno|cure palliative|malat[oa] terminale|(?:in|sulla) sedia a rotelle`
      + String.raw`|frattura (?:del |della |al |alla |dell')(?:polso|braccio|gamba|caviglia|tibia|femore|costola|clavicola|ginocchio|gomito|spalla|mano|piede|naso|bacino|anca)|(?:rott[oa]|fratturat[oa]) (?:il |la |una? )(?:polso|braccio|gamba|caviglia|femore|ginocchio|gomito|spalla|mano|piede|naso|anca)|(?:ho|ha|hanno) (?:la febbre|la febbre alta|l'influenza)|insonnia`,
  },
];


// Santé et droit (CONCEPTS_A). Le début d'un mot par \b, sa fin par (?!\w). Lus sur la lecture du vocabulaire, noms de
// fichier et CamelCase coupés compris (lectureVocabulaire).
//
// Chaque motif relit tout le texte : les petits concepts se lisent donc ensemble, par paquets d'environ 2 Ko, mesurés les plus
// rapides. Plus gros, un paquet s'essaie plus lentement à chaque mot. Le résultat ne change pas : un paquet trouve ce qu'un de
// ses concepts trouve, et chacun garde ses exclusions.
const PAQUET = 2_000;
export const CONCEPTS_MOTS: readonly RegExp[] = enPaquets(CONCEPTS_A.map((c) => corpsConcept(c))).map(motifDe);

/** Des corps de motif réunis, du plus court au plus long. Un corps plus long qu'un paquet reste seul. */
function enPaquets(corps: readonly string[]): string[] {
  const paquets: string[] = [];
  for (const c of [...corps].sort((a, b) => a.length - b.length)) {
    const dernier = paquets.length - 1;
    if (dernier >= 0 && paquets[dernier].length + c.length < PAQUET) paquets[dernier] += `|${c}`;
    else paquets.push(c);
  }
  return paquets;
}

/** Leurs tournures avec un nom, lues à part : la majuscule du nom compte, celle des autres mots non. */
const CONCEPTS_NOMS = CONCEPTS_A.flatMap((c) => (c.noms ? [{ c, motif: new RegExp(String.raw`\b(?:${c.noms})(?!\w)`, "gi") }] : []));

/** Une tournure avec un nom est là, et c'en est bien un. Sans matchAll, qui refait le motif à chaque appel : il se lirait plus lentement. */
function nomme({ c, motif }: (typeof CONCEPTS_NOMS)[number], t: string): boolean {
  motif.lastIndex = 0;
  for (let m = motif.exec(t); m; m = motif.exec(t)) {
    const nom = m.slice(1).find((g) => g !== undefined) ?? "";
    const debut = m.index + m[0].indexOf(nom);
    if (estUnNom(nom, t.slice(Math.max(0, debut - 40), debut), c)) return true;
  }
  return false;
}

/**
 * Le motif d'un concept, ses langues réunies (ou une seule, `langue`) : ses exclusions valent pour toutes, quelle que soit
 * la langue qui trouve le mot.
 */
export function motifConcept(c: ConceptA, langue?: "fr" | "en" | "de" | "it"): RegExp {
  return motifDe(corpsConcept(c, langue));
}
function corpsConcept(c: ConceptA, langue?: "fr" | "en" | "de" | "it"): string {
  const corps = langue ? c[langue] : [c.fr, c.en, c.de, c.it, c.es].filter(Boolean).join("|");
  return `${c.avant ? `(?<!${c.avant})` : ""}${c.sauf ? `(?!${c.sauf})` : ""}(?:${corps})`;
}
function motifDe(corps: string): RegExp {
  return new RegExp(String.raw`\b(?:${corps})(?!\w)`, "i");
}

// Le reste du vocabulaire, lu sans couper « _ » ni le CamelCase : « ${DB_MDP} » est un nom de variable, pas un secret dit.
const MOTS_A = [
  // Opinions, religion, orientation
  /\b(religion|religieu\w*|syndiqu\w*|orientation sexuelle|homosexu\w*|parti politique)\b/i,
  // Secrets
  /\b(mot de passe|mots de passe|mdp|password|code secret|code pin|code d'acc[èe]s)\b/i,
  // Pièces d'identité (pas de bord de mot après une lettre accentuée : \b ne la compte pas comme une lettre)
  /\b(passeport|carte (?:nationale )?d['’]identit[ée]|pi[èe]ce d['’]identit[ée]|permis de conduire|titre de s[ée]jour)/i,
  /\b(?:passport (?:number|no|details|scan|copy|photo)\b|passport (?:n°|#)|(?:national )?id(?:entity)? card\b|driver['’]?s licen[cs]e\b|driving licen[cs]e\b|residence permit\b)/i,
];

/** Une ligne lisible à la machine d'un passeport ou d'une carte d'identité : 30, 36 ou 44 signes A-Z, 0-9 ou <. */
function mrz(t: string): boolean {
  for (const m of t.matchAll(/(?<![A-Z0-9<])[A-Z0-9<]{30,44}(?![A-Z0-9<])/g)) {
    const l = m[0];
    if ((l.length === 30 || l.length === 36 || l.length === 44) && l.includes("<<") && l.replace(/</g, "").length >= 10) return true;
  }
  return false;
}

// Les clés d'API, jetons et clés privées : des formes reconnaissables (un préfixe, une structure ou le nom de la valeur),
// chacune avec sa longueur réelle, pour éviter les faux positifs : un faux positif renvoie une tâche entière aux modèles
// maison. Chaque motif lit au plus quelques centaines de signes depuis chaque début possible : le temps reste linéaire sur un
// long texte.

/**
 * Le début d'une clé : après un signe qui ne peut pas en faire partie (`exclus`), ou après un signe échappé ou encodé
 * (« \n » en deux signes, « %22 », « \u0022 ») : le contrôle de sortie lit le JSON de ce qui part, et une clé peut venir
 * d'une adresse encodée.
 */
const avant = (exclus: string) => String.raw`(?:(?<!${exclus})|(?<=\\[nrt])|(?<=%[0-9A-Fa-f]{2})|(?<=\\u[0-9A-Fa-f]{4}))`;
const DEBUT = avant("[A-Za-z0-9_]");
/** Pour un corps qui admet le tiret : un tiret avant le début n'en ouvre pas un nouveau. */
const DEBUT_TIRET = avant("[A-Za-z0-9_-]");
const FIN = String.raw`(?![A-Za-z0-9_-])`;
/** Après un préfixe : `n` signes, dont une lettre collée à un chiffre (un mot composé, une date ou un nom de fichier n'en a pas). */
const suite = (signes: string, n: number) => String.raw`(?=${signes}{0,64}?(?:[A-Za-z]\d|\d[A-Za-z]))${signes}{${n}}`;
const cle = (corps: string, drapeaux = "", debut = DEBUT) => new RegExp(debut + corps, drapeaux);

/** Reprises par l'instance, qui retire aussi ces clés d'un message (commun/secrets.ts, par `trouveCle`). */
export const MOTIFS_CLES: readonly RegExp[] = [
  // Clés à préfixe « sk- », suivi ou non d'un second préfixe.
  cle(String.raw`sk-${suite("[A-Za-z0-9_-]", 20)}`),
  // Clés secrètes et restreintes à préfixe « sk_ » ou « rk_ », et secrets de signature. La clé publiable (pk_live_, pk_test_)
  // est faite pour être servie dans une page web : publique, elle reste en dehors.
  cle(String.raw`(?:sk|rk)_(?:live_|test_)?[A-Za-z0-9]{24}`),
  cle(String.raw`gsk_[A-Za-z0-9]{40}`),
  cle(String.raw`whsec_[A-Za-z0-9]{24}`),
  // Identifiants de clés d'accès d'infrastructure : 20 signes exactement.
  cle(String.raw`(?:AKIA|ASIA)[A-Z0-9]{16}${FIN}`),
  // Jetons de dépôts de code.
  cle(String.raw`gh[pousr]_[A-Za-z0-9]{36}`),
  cle(String.raw`github_pat_[A-Za-z0-9_]{50}`),
  cle(String.raw`glpat-[A-Za-z0-9_-]{20}`, "", DEBUT_TIRET),
  // Jetons et liens d'entrée de messageries d'équipe, et jeton d'un robot de messagerie (son numéro, « : », puis « AA »).
  cle(String.raw`(?:xox[abposre]|xapp)-${suite("[A-Za-z0-9-]", 20)}`),
  /hooks\.slack\.com\/services\/T[A-Z0-9]{6,16}\/B[A-Z0-9]{6,16}\/[A-Za-z0-9]{20}/,
  cle(String.raw`\d{8,10}:AA[A-Za-z0-9_-]{33}${FIN}`, "", `(?:${DEBUT}|(?<=bot))`),
  // Clés d'API, secrets et jetons d'accès à préfixe des grands services : 39 signes pour AIza, 36 après npm_.
  cle(String.raw`AIza[A-Za-z0-9_-]{35}${FIN}`),
  cle(String.raw`GOCSPX-[A-Za-z0-9_-]{24}`),
  cle(String.raw`ya29\.[A-Za-z0-9_-]{30}`),
  cle(String.raw`hf_[A-Za-z0-9]{30}`),
  cle(String.raw`npm_[A-Za-z0-9]{36}${FIN}`),
  cle(String.raw`SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}${FIN}`),
  cle(String.raw`shp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}${FIN}`),
  cle(String.raw`EAA[A-Za-z0-9]{60}`),
  // Un jeton signé (JWT) : trois parties en base64url, l'en-tête et le contenu en JSON. Chaque partie est lue d'un seul tenant.
  cle(String.raw`eyJ(?=([A-Za-z0-9_-]{10,1000}))\1\.ey(?=([A-Za-z0-9_-]{10,20000}))\2\.[A-Za-z0-9_-]{16}`, "", DEBUT_TIRET),
  // Une clé privée en bloc PEM, suivie de son contenu (une ligne de base64).
  /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,300}?(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{40}/,
  // Une clé privée PEM encodée en base64, où qu'elle soit : « PRIVATE KEY----- » sous ses trois alignements.
  /UFJJVkFURSBLRVktLS0tL|BSSVZBVEUgS0VZLS0tLS|QUklWQVRFIEtFWS0tLS0t/,
  // Une adresse avec identifiant (vide ou non) et mot de passe (schéma://nom:mot-de-passe@hôte), le mot de passe jusqu'au
  // dernier « @ » devant un hôte.
  cle(
    String.raw`[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"'<>\\]{0,64}:(?!\d{1,5}[/?])(?!(?:password|passwd|pass|pwd|secret|motdepasse|mdp|changeme|\*{1,64}|x{1,64}|•{1,64}|<[^>]{0,64}>|\$\{?\w{1,64}\}?|\{\{?[^}]{0,64}\}?\})@)[^\s"'<>\\]{3,128}@[A-Za-z0-9]`,
    "i",
  ),
  // Une valeur d'en-tête d'autorisation.
  cle(String.raw`Bearer\s{1,8}${suite("[A-Za-z0-9._~+/-]", 20)}`, "i"),
  // Une valeur nommée comme un secret (« api_key », « client_secret », « access_token »…), en JSON, en variable ou dans une
  // adresse.
  cle(
    String.raw`(?:api[_-]?key|client[_-]?secret|secret[_-]?access[_-]?key|secret[_-]?key|api[_-]?secret|app[_-]?secret|jwt[_-]?secret|npm[_-]?token|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|AccountKey)["'\\\s]{0,10}[:=]["'\\\s]{0,10}${suite("[A-Za-z0-9_+/=.~-]", 16)}`,
    "i",
    avant("[A-Za-z0-9]"),
  ),
];

/** Une suite en base64 décodée, ou null. */
function base64(s: string): string | null {
  const b = s.replace(/=+$/, "");
  try {
    return atob(b.length % 4 === 1 ? b.slice(0, -1) : b);
  } catch {
    return null;
  }
}

/** Les formes vérifiées après coup : le motif trouve un candidat, `valide` décide sur sa valeur (le premier groupe). */
const VERIFIES: readonly { motif: RegExp; valide: (v: string) => boolean }[] = [
  // Un en-tête d'autorisation « Basic » : les octets décodés sont « nom:mot-de-passe ».
  {
    motif: /Authorization["'\\\s]{0,10}:["'\\\s]{0,10}Basic[ \t]{1,4}([A-Za-z0-9+/]{8,2048}={0,2})/gi,
    valide: (v) => /^[^\x00-\x1F\x7F:]{0,256}:[^\x00-\x1F\x7F]*$/.test(base64(v) ?? ""),
  },
  // Une clé privée PEM encodée en base64 (« -----BEGIN » donne « LS0tLS1CRUdJTi »).
  {
    motif: /(LS0tLS1CRUdJTi[A-Za-z0-9+/]{30,82})/g,
    valide: (v) => /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY/.test(base64(v.slice(0, v.length - (v.length % 4))) ?? ""),
  },
];

function cleDans(t: string): boolean {
  if (MOTIFS_CLES.some((r) => r.test(t))) return true;
  for (const { motif, valide } of VERIFIES) for (const m of t.matchAll(motif)) if (valide(m[1])) return true;
  return false;
}

/**
 * Les invisibles que retire la lecture des détecteurs (W12, choix de Julien du 12.12.2026) : tout signe ignorable par défaut
 * (\p{Default_Ignorable_Code_Point} : signes sans largeur, joints, U+034F, sélecteurs de variante, remplissages hangul
 * U+115F, U+1160, U+3164, U+FFA0…), tout \p{Cf}, le blanc braille U+2800, les contrôles C0 hors tabulation et fins de ligne, DEL
 * et les contrôles C1. Plus large que sansInvisibles de commun/html-restreint.ts, qui sert aux articles et ne change pas.
 */
const INVISIBLES_LECTURE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/gu;
const MARQUES = /\p{M}/gu;
const CHIFFRES_AUTRES = /(?![0-9])\p{Nd}/gu;
const TIRETS = /[\p{Pd}\u2212]/gu;
const TIRET_ENTRE_CHIFFRES = /(?<=[0-9])-(?=[0-9])/g;
const BARRE_ENTRE = /(?<=[A-Za-z0-9])[/·](?=[A-Za-z0-9])/g;
const BLANCS = /[\s\p{Zs}]+/gu;
const APOSTROPHES = /[\u2018\u2019\u02BC\u2032]/g;
const CAMEL = /(?<=\p{Ll})(?=\p{Lu})/gu;
/**
 * La lecture du vocabulaire (CONCEPTS_A), faite sur chaque lecture du texte : en NFC (« a » et son accent combiné font « à »),
 * les apostrophes en « ' », les tirets en « - », « _ » en espace
 * (« ordonnance_2026.pdf »), un mot en CamelCase coupé (« CertificatMedical »), toute suite de blancs en une espace. Les formats
 * et les clés se lisent sans elle.
 */
export function lectureVocabulaire(t: string): string {
  return coupee(lectureCommune(t));
}

/** « _ » en espace et le CamelCase coupé, seulement s'il y en a : la plupart des textes n'en ont pas. */
const A_COUPER = /_|\p{Ll}\p{Lu}/u;
const coupee = (t: string) => (A_COUPER.test(t) ? reunirBlancs(t.replace(/_/g, " ").replace(CAMEL, " ")) : t);
/** Toute suite de blancs en une espace, seulement s'il y a autre chose qu'une espace seule (en JavaScript, \s couvre \p{Zs}). */
const A_REUNIR = /[^\S ]| {2}/;
const reunirBlancs = (t: string) => (A_REUNIR.test(t) ? t.replace(BLANCS, " ") : t);

/** La lecture du vocabulaire sans « _ » ni CamelCase coupés, pour le reste de MOTS_A. */
function lectureCommune(t: string): string {
  return reunirBlancs(enForme(t, "NFC").replace(APOSTROPHES, "'").replace(TIRETS, "-"));
}

/** La prophylaxie du VIH, écrite comme son sigle : « prep » en minuscules est une préparation (« meal prep »). */
const PREP = /\bPrEP\b/;

/**
 * Le vocabulaire dans les lectures d'un texte, l'une après l'autre : les garder toutes prendrait, sur un long texte, la
 * mémoire de plusieurs copies. Une lecture qui ne diffère de la précédente que par ses blancs est ici la même : lue une fois.
 */
function vocabulaireA(ls: readonly string[]): boolean {
  let precedente: string | undefined;
  return ls.some((l) => {
    const commune = lectureCommune(l);
    if (commune === precedente) return false;
    precedente = commune;
    if (PREP.test(commune) || MOTS_A.some((r) => r.test(commune))) return true;
    const v = coupee(commune);
    return CONCEPTS_MOTS.some((r) => r.test(v));
  });
}

/** Les tournures avec un nom (CONCEPTS_A, noms). */
const nomsA = (t: string): boolean => {
  const v = lectureVocabulaire(t);
  return CONCEPTS_NOMS.some((r) => nomme(r, v));
};

/** Le vocabulaire entier, noms compris. Ceux-ci dans la dernière lecture seulement : sans marques ni blancs répétés, elle leur suffit. */
const toutVocabulaire = (ls: readonly string[]): boolean => vocabulaireA(ls) || nomsA(ls[ls.length - 1]);

/** Une fin de ligne, puis les blancs, les signes sans largeur et le « > » d'un mail cité qui la suivent. */
const FIN_LIGNE = String.raw`[\n\r\f\v\x85\u2028\u2029][\s\x85\u200B-\u200F\u2060>]*`;
/**
 * Une ligne qui n'est qu'un numéro de page, tombée entre les deux moitiés d'un mot coupé d'une page à l'autre (règle de Julien
 * du 29.12.2026), sous ses écritures courantes dans les quatre langues. Rien d'autre sur la ligne. Ses blancs sont bornés, sauf
 * les derniers, donc chaque essai s'arrête vite.
 */
const NUMERO = String.raw`\d{1,4}(?:[ \xA0]{0,2}(?:[/|]|sur|of|von|di)[ \xA0]{0,2}\d{1,4})?`;
const NOM_PAGE = String.raw`(?:page|seite|pagina|pag\.?|[ps]\.)`;
const NUMERO_PAGE = String.raw`(?:[-–—|(\[][ \xA0]{0,2})?(?:${NOM_PAGE}[ \xA0]{0,2}[:|]?[ \xA0]{0,2}${NUMERO}|${NUMERO}(?:[ \xA0]{0,2}\|?[ \xA0]{0,2}${NOM_PAGE})?)(?:[ \xA0]{0,2}[-–—|)\].])?[ \t\xA0\u200B-\u200F\u202F]*`;
/** Les traits où un mot se coupe ou se compose. Un texte qui n'en a aucun n'a rien à recoller. */
const TRAITS = String.raw`[-\xAC\xAD\u2010-\u2012\u2212\uFE63\uFF0D\x02\uFFFE]`;
const UN_TRAIT = new RegExp(TRAITS);
/**
 * Une coupure en fin de ligne : une lettre, un trait d'union, une fin de ligne, puis une lettre. Le trait est « - », l'un de ses
 * jumeaux, la césure U+00AD, « ¬ » ou les signes que rend la copie d'un PDF (U+0002, U+FFFE) ; jamais le demi-cadratin d'une
 * incise. Deux espaces au plus le précèdent (un PDF le pose parfois à part) ; des blancs, des signes sans largeur et le « > »
 * d'un mail cité peuvent le suivre. Aucun trait n'est de ceux-là, donc chaque suite se lit une fois : le temps reste linéaire.
 */
const DEBUT_COUPURE = String.raw`(?<=\p{L}[\p{M}\p{Cf}]{0,4})[ \xA0\u202F]{0,2}${TRAITS}[ \t\xA0\u1680\u2000-\u200F\u202F\u205F\u2060\u3000\uFEFF]*${FIN_LIGNE}`;
const COUPURE = new RegExp(String.raw`${DEBUT_COUPURE}(?=\p{L})`, "gu");
/** La même, un ou deux numéros de page entre les deux moitiés (le bas d'une page, le haut de la suivante). */
const COUPURE_PAGES = new RegExp(String.raw`${DEBUT_COUPURE}(?:${NUMERO_PAGE}${FIN_LIGNE}){0,2}(?=\p{L})`, "giu");
/**
 * Le même texte, ses coupures en fin de ligne ôtées. `trait` prend leur place : aucun pour un mot coupé (« schizo-\nphrénie »),
 * « - » pour un mot composé, coupé au trait qu'il a déjà (« sage-\nfemme », « IV-\nRente »). `pages` : aussi celles qu'un
 * numéro de page sépare.
 */
export function motsRecolles(t: string, trait: "" | "-" = "", pages = false): string {
  return t.replace(pages ? COUPURE_PAGES : COUPURE, trait);
}

/**
 * Un trait d'union dans un mot : « anti-dépresseurs » se lit aussi « antidépresseurs ». Devant une minuscule, ou entre deux
 * capitales : devant une seule capitale, c'est un nom composé (« Velo-Klinik »), dont chaque moitié se lit déjà.
 */
const TRAIT_DANS_UN_MOT = /(?<=\p{L}[\p{M}\p{Cf}]{0,4})[-\u2010\u2011](?=\p{Ll})|(?<=\p{Lu}[\p{M}\p{Cf}]{0,4})[-\u2010\u2011](?=\p{Lu})/gu;
const sansTraits = (t: string) => t.replace(TRAIT_DANS_UN_MOT, "");

/**
 * Le vocabulaire, puis celui des mots recollés, si le texte a des coupures en fin de ligne (sans le trait puis avec, avec les
 * numéros de page sautés ou non) ou des traits d'union dans ses mots (sans eux). Ces lectures s'ajoutent à celles du texte et
 * les unes aux autres, sans en remplacer une : elles ne peuvent que trouver plus. Les formats et les clés ne les lisent pas.
 * Avec le trait, la dernière lecture suffit : les mots où un accent compte se lisent déjà sans lui.
 */
function vocabulaireRecolle(ls: readonly string[]): boolean {
  if (toutVocabulaire(ls)) return true;
  const t = ls[0];
  // Sans aucun trait, chaque lecture d'après serait le texte lui-même : inutile de le parcourir encore.
  if (!UN_TRAIT.test(t)) return false;
  const lus = new Set([t]);
  const relu = (r: string, avecTrait = false) => {
    if (lus.has(r)) return false;
    lus.add(r);
    const autres = lectures(r, CROISSANCE * t.length + MARGE);
    return autres === null || toutVocabulaire(avecTrait ? autres.slice(-1) : autres);
  };
  for (const pages of [false, true]) {
    const colle = motsRecolles(t, "", pages);
    if (relu(colle) || relu(motsRecolles(t, "-", pages), true) || relu(sansTraits(colle))) return true;
  }
  return relu(sansTraits(t));
}

/**
 * Un chiffre d'une autre écriture (\p{Nd}) ramené au chiffre ASCII de même valeur. Unicode n'attribue les chiffres décimaux
 * que par suites contiguës de dix, de 0 à 9 : la valeur est le nombre de chiffres qui le précèdent sans interruption,
 * modulo 10 (plusieurs suites peuvent se suivre).
 */
const valeurs = new Map<string, string>();
function chiffreAscii(c: string): string {
  let v = valeurs.get(c);
  if (v === undefined) {
    let cp = c.codePointAt(0)!;
    let n = 0;
    while (/\p{Nd}/u.test(String.fromCodePoint(cp - 1))) {
      cp--;
      n++;
    }
    v = String(n % 10);
    valeurs.set(c, v);
  }
  return v;
}

/**
 * La garde de mémoire de la lecture (W12) : un texte de plus de LECTURE_MAX signes n'est pas lu, et une lecture qui dépasse
 * CROISSANCE fois la longueur du texte (plus MARGE, pour qu'un texte de quelques signes qui se décomposent, « ﷺ » en donne
 * 18, ne compte pas) est arrêtée là. Dans les deux cas, le texte est de classe A d'office, raison « lecture-bornee » : un
 * échec fermé. Le texte tel quel n'est jamais jugé seul à la place, une donnée cachée dans la lecture passerait.
 *
 * Effet voulu sur les appelants : une requête de modèle de plus de deux millions de signes reste sur les modèles maison
 * (passerelle, route « maison »), et un document dont le texte dépasse la borne est déposé sensible (src/titulaire/
 * documents.ts, preparer : un fichier va jusqu'à 10 Mio).
 *
 * La recherche des secrets (commun/secrets.ts) lit avec une borne absolue, BORNE_SECRETS, au lieu de la borne relative : à la
 * passerelle, un texte qui gonfle est un doute et va en classe A ; pour les secrets, un signe répété n'est pas un secret.
 * BORNE_SECRETS ne laisse pas la lecture dépasser LECTURE_MAX signes : au-delà, la forme NFKC du texte, que la recherche des
 * secrets lit aussi, dépasserait elle-même LECTURE_MAX, et le texte serait un secret d'office ; le lire en entier ne
 * changerait rien au verdict, et coûterait jusqu'à quatre fois plus de mémoire.
 */
export const LECTURE_MAX = 2_000_000;
const CROISSANCE = 4;
const MARGE = 64;
/** La borne de la lecture pour la recherche des secrets : LECTURE_MAX signes lus, quel que soit le texte. */
export const BORNE_SECRETS = LECTURE_MAX + MARGE;
/** La lecture se fait par morceaux de cette taille au plus, coupés devant un signe ASCII : la borne s'y contrôle en route. */
const MORCEAU = 1 << 16;

/**
 * La lecture signe à signe : sans invisibles, NFKD sans marques (\p{M}), NFKC, chaque chiffre en ASCII, chaque tiret
 * (\p{Pd}, U+2212) en « - ». null si elle dépasse `borne`. Coupée en morceaux devant un signe ASCII, qui ne se compose
 * avec aucun signe qui le précède et garde ses marques avec lui ; sans signe ASCII dans le dernier demi-morceau, la coupe
 * ne sépare jamais deux moitiés d'un signe (une paire de substitution). Les marques étant retirées, une coupe ailleurs ne
 * change que la composition des jamos hangul, sans chiffre ni lettre latine.
 */
export function lectureDesSignes(t: string, borne: number): string | null {
  const s = t.replace(INVISIBLES_LECTURE, "");
  const morceaux: string[] = [];
  let n = 0;
  for (let i = 0; i < s.length; ) {
    let j = Math.min(i + MORCEAU, s.length);
    if (j < s.length) {
      let k = j;
      while (k > i + MORCEAU / 2 && s.charCodeAt(k) >= 0x80) k--;
      if (s.charCodeAt(k) < 0x80) j = k;
      else if (s.charCodeAt(j) >= 0xdc00 && s.charCodeAt(j) <= 0xdfff) j--;
    }
    const p = enForme(enForme(s.slice(i, j), "NFKD").replace(MARQUES, ""), "NFKC").replace(CHIFFRES_AUTRES, chiffreAscii).replace(TIRETS, "-");
    n += p.length;
    if (n > borne) return null;
    morceaux.push(p);
    i = j;
  }
  return morceaux.join("");
}

/** Un texte tout en ASCII visible, sans blancs répétés, sans « - » entre deux chiffres ni « / » entre deux lettres ou chiffres. */
const ASCII_VISIBLE = /^[\x20-\x7E]*$/;
const A_RELIRE = /  |[0-9]-[0-9]|[A-Za-z0-9]\/[A-Za-z0-9]/;

/**
 * Les lectures d'un texte que jugent les détecteurs (W12, choix de Julien du 12.12.2026), ou null si le texte dépasse la
 * garde de mémoire (LECTURE_MAX, CROISSANCE) : il est alors de classe A d'office.
 *
 * 1. Le texte tel quel, toujours jugé en premier.
 * 2. Sa lecture signe à signe (lectureDesSignes) : sans invisibles, sans marques, en NFKC, ses chiffres en ASCII, ses tirets
 *    en « - ». Un numéro, un mot ou une clé coupés par un signe sans largeur ou un remplissage, accentués, écrits en pleine
 *    chasse ou en chiffres d'une autre écriture sont lus entiers ; une clé ou un numéro de sécurité sociale américain y
 *    gardent leurs tirets et leurs « / ».
 * 3. La même, ses séparateurs relus (secondeLecture) : « - » entre deux chiffres, « / » et « · » entre deux lettres ou
 *    chiffres ASCII comme une espace, toute suite de blancs (tabulations, fins de ligne, espaces de toute largeur) comme une
 *    espace. Ni « _ » ni « , » : ils séparent des noms de code et les nombres d'un tracé, lus ainsi à tort.
 *
 * Chaque lecture s'ajoute aux autres : elle ne peut que trouver plus. Leur limite : des lettres d'un autre alphabet qui
 * imitent le latin, ou un numéro espacé signe par signe, ne sont pas reconnus (un numéro d'assuré l'est : assures.ts).
 *
 * Un texte en ASCII visible, sans blancs répétés, sans « - » entre deux chiffres ni « / » entre deux lettres ou chiffres
 * (ASCII_VISIBLE, A_RELIRE) a une seule lecture : chaque étape le laisse tel quel (aucun invisible, aucune marque, NFKD et
 * NFKC sans effet sur l'ASCII, « - » est déjà le tiret lu, son seul blanc est l'espace, jamais doublée).
 */
export function lectures(t: string, borne = CROISSANCE * t.length + MARGE): readonly string[] | null {
  return lire(t, borne)?.toutes ?? null;
}

/** Les lectures d'un texte, et les deux premières seules (Detecteur, `cellules`). */
interface Lues {
  toutes: readonly string[];
  cellules: readonly string[];
}
function lire(t: string, borne = CROISSANCE * t.length + MARGE): Lues | null {
  if (t.length > LECTURE_MAX) return null;
  if (ASCII_VISIBLE.test(t) && !A_RELIRE.test(t)) return { toutes: [t], cellules: [t] };
  const signes = lectureDesSignes(t, borne);
  if (signes === null) return null;
  const separes = reunirBlancs(signes.replace(TIRET_ENTRE_CHIFFRES, " ").replace(BARRE_ENTRE, " "));
  return { toutes: [...new Set([t, signes, separes])], cellules: [...new Set([t, signes])] };
}

/** La dernière lecture d'un texte (lectures, 3), ou null au-delà de la garde de mémoire : pour les essais. */
export function secondeLecture(t: string): string | null {
  const ls = lectures(t);
  return ls && ls[ls.length - 1];
}

/**
 * Le texte contient-il une clé d'API, un jeton ou une clé privée ? Dans l'une de ses lectures ; oui au-delà de la garde.
 * `borne`, celle de la lecture (lectures) : BORNE_SECRETS pour la recherche des secrets.
 */
export function trouveCle(t: string, borne?: number): boolean {
  const ls = lectures(t, borne);
  return ls === null || ls.some(cleDans);
}

/**
 * Un signe encodé dans une adresse (« %2F »), même deux fois (« %252F »). Une suite de signes hors de l'ASCII visible (une fin de
 * ligne, une espace insécable, « ° », « é ») se lit comme une espace.
 */
const encode = (sauf = "") => new RegExp(`(?:%${sauf}(?:25)*[0189A-F][0-9A-F])+|%${sauf}(?:25)*([2-7][0-9A-F])`, "gi");
const ENCODE = encode();
/** « % » entre un nombre et quatre chiffres peut être un signe du texte (« 100%4111… »). « %20 » et « %25 » restent des signes encodés. */
const POUR_CENT = "(?<=[0-9] ?%)(?!2[05])[0-9]{4}";
const AVEC_POUR_CENT = new RegExp(`%${POUR_CENT}`);
const ENCODE_SAUF_POUR_CENT = encode(`(?!${POUR_CENT})`);
/**
 * Le texte décodé ; `signe` remplace chaque signe décodé. Signe par signe, et non par `replace`, qui garde toutes les occurrences en
 * mémoire avant de commencer.
 */
function decoder(t: string, encodes = ENCODE, signe?: string): string {
  let lu = "";
  let fin = 0;
  for (const m of t.matchAll(encodes)) {
    lu += t.slice(fin, m.index) + (signe ?? (m[1] ? String.fromCharCode(parseInt(m[1], 16)) : " "));
    fin = m.index + m[0].length;
  }
  return fin ? lu + t.slice(fin) : t;
}
/** Un montant à deux décimales, une année ou la plupart des dates en chiffres, au début d'un texte : ce qui peut toucher la fin d'un IBAN dans un relevé. */
const MONTANT_OU_DATE =
  /^(?:[0-9]{1,7}(?:['’ .,][0-9]{3})*[.,][0-9]{2}|(?:0[1-9]|[12][0-9]|3[01])([/-])(?:0[1-9]|1[0-2])\1(?:19|20)[0-9]{2}|(?:19|20)[0-9]{2}(?:(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))?)(?![0-9])/;
/** Le mot qui nomme un IBAN, juste devant lui (« IBAN : », « client_iban= »). */
const NOMME_IBAN = /(?<![A-Z])iban[^A-Z0-9]{0,8}$/i;
/** Un IBAN en groupes de quatre, comme il s'imprime. */
const PAR_QUATRE = /^(?:[A-Z0-9]{4}[ .-])+[A-Z0-9]{1,4}$/i;
/**
 * Un IBAN collé à un mot (« ref_BE68… », « ref%2FBE68… », « refBE68… ») : aucune limite de mot n'en marque le début ni la fin. Il
 * compte au format exact de son pays, longueur comprise, et tout en majuscules ou tout en minuscules : un jeton tiré au hasard mêle
 * les deux. Un chiffre qui le suit en fait un nombre plus long (une date et son heure auraient la clé une fois sur cent), sauf si l'IBAN
 * est en groupes, si `MONTANT_OU_DATE` admet la suite, ou si le mot « iban » est juste devant.
 */
function ibanColle(t: string): boolean {
  for (const m of t.matchAll(/(?=([A-Z]{2}\d{2}(?:[ .-]?[A-Z0-9]{4}){2,7}(?:[ .-]?[A-Z0-9]{1,4})?))/gi)) {
    const s = sansEspaces(m[1]);
    for (const v of auFormat(s.toUpperCase())) {
      if (!(s.startsWith(v) || s.startsWith(v.toLowerCase())) || !ibanValide(v)) continue;
      let fin = m.index;
      for (let n = 0; n < v.length; fin++) if (/[A-Z0-9]/i.test(t[fin])) n++;
      if (!/[0-9]/.test(t.charAt(fin)) || PAR_QUATRE.test(t.slice(m.index, fin)) || MONTANT_OU_DATE.test(t.slice(fin, fin + 40)) || NOMME_IBAN.test(t.slice(Math.max(m.index - 16, 0), m.index))) return true;
    }
  }
  return false;
}
/**
 * Les groupes du compte dans les pays où il s'écrit aussi comme avant l'IBAN : la banque, le guichet, le compte et sa clé, dans l'ordre
 * du registre (« FR14 20041 01005 0500013M026 06 », « IT60 X 05428 11101 000000123456 », « ES91 2100 0418 45 0200051332 »). Les six
 * chiffres de la banque se coupent ou non au Royaume-Uni et en Irlande (« 601613 », « 60-16-13 »), et les huit du compte aussi
 * (« 31926819 », « 3192 6819 »). Les huit et dix chiffres de l'Allemagne se lisent déjà par quatre.
 */
const GROUPES_NATIONAUX = { "FR|MC": [5, 5, 11, 2], "IT|SM": [1, 5, 5, 12], ES: [4, 4, 2, 10], PT: [4, 4, 11, 2], BE: [3, 7, 2], "CH|LI": [5, 12], AT: [5, 11], LU: [3, 13], "GB|IE": [4, 2, 2, 2, 4, 4] };
const NATIONAUX = Object.entries(GROUPES_NATIONAUX)
  .map(([pays, groupes]) => `(?:${pays})\\d{2}${groupes.map((n) => `[ .-]?[A-Z0-9]{${n}}`).join("")}`)
  .join("|");
const IBAN_NATIONAL = new RegExp(`\\b(?=((?:${NATIONAUX})\\b))`, "gi");
const IBAN_NATIONAL_COLLE = new RegExp(`(?=(${NATIONAUX}))`, "gi");
/**
 * Le même, collé à un mot ou à un nombre, dans une seule casse. Deux signes au moins séparent ses groupes : une référence en a rarement
 * deux à ces places, et un UUID jamais : de ces pays, seule la Belgique a un code qui s'écrit en hexadécimal, et ses groupes ne tombent
 * pas sur les tirets d'un UUID. À revoir si un pays s'ajoute à la table.
 */
function ibanNationalColle(t: string): boolean {
  for (const [, trouve] of t.matchAll(IBAN_NATIONAL_COLLE)) {
    const s = sansEspaces(trouve);
    if (trouve.length >= s.length + 2 && (s === s.toUpperCase() || s === s.toLowerCase()) && ibanValide(s)) return true;
  }
  return false;
}
/**
 * Un IBAN en majuscules ou non, groupé par des espaces, des points ou des tirets. Chaque début possible est essayé : un groupe qui
 * précède l'IBAN (« ab12 », la fin d'un identifiant) n'en avale pas les premiers chiffres.
 */
function ibanSeul(t: string): boolean {
  for (const m of t.matchAll(/\b(?=([A-Z]{2}\d{2}(?:[ .-]?[A-Z0-9]{4}){2,7}(?:[ .-]?[A-Z0-9]{1,4})?\b))/gi)) if (debuts(m[1]).some(([s]) => ibanValide(s))) return true;
  for (const m of t.matchAll(IBAN_NATIONAL)) if (ibanValide(m[1])) return true;
  return false;
}

/**
 * Un UUID, l'identifiant que rendent la plupart des outils tiers, `joint` entre ses groupes. Aucun autre chiffre hexadécimal ne le
 * touche. Ses huit premiers se cherchent avant ce qui les précède : sur un long texte, c'est bien plus rapide.
 */
export const formeUuid = (joint: string, devant = avant("[0-9A-Fa-f]")) => "(?=[0-9A-Fa-f]{8})" + devant + `[0-9A-Fa-f]{8}(?:${joint}[0-9A-Fa-f]{4}){3}${joint}[0-9A-Fa-f]{12}(?![0-9A-Fa-f])`;
/** Avec ou sans ses tirets. Dans la dernière lecture, une espace y remplace un tiret entre deux chiffres. */
const UUID = new RegExp(formeUuid("[ -]?"), "g");
/** Le même, avec ses quatre tirets ou sans aucun : un numéro collé et une date peuvent en imiter un, leurs tirets posés à moitié. */
const UUID_ENTIER = new RegExp("(?=[0-9A-Fa-f]{8})" + avant("[0-9A-Fa-f]") + String.raw`[0-9A-Fa-f]{8}(?:[0-9A-Fa-f]{24}|(?:[ -][0-9A-Fa-f]{4}){3}[ -][0-9A-Fa-f]{12})(?![0-9A-Fa-f])`, "g");
/** Un texte sans ses UUID, chacun à sa place pour que rien ne se rejoigne. */
const sansUuid = (t: string, uuid = UUID_ENTIER) => t.replace(uuid, (u) => "|".repeat(u.length));

/** Un IBAN, seul ou collé à un mot, dans le texte décodé puis tel quel (« 100%DE89… »). Le second se cherche hors des UUID. */
function ibanDans(t: string): boolean {
  if (ibanSeul(t)) return true;
  // Les UUID ne se retirent que si un premier passage trouve un IBAN : le cas est rare.
  const colle = (lu: string) => ibanNationalColle(lu) || (ibanColle(lu) && ibanColle(sansUuid(lu)));
  const lu = decoder(t);
  return colle(lu) || (lu !== t && colle(t));
}

/**
 * Les débuts et les longueurs des cartes de paiement : UATP, GPN, JCB, Mastercard et Mir, Diners Club, China T-Union, American
 * Express, Visa, tout ce qui commence par 5 ou par 6 (Mastercard, Maestro, Discover, UnionPay, RuPay, Verve), RuPay en 81 et 82,
 * l'Ouzbékistan en 8600, et les réseaux nationaux en 9 (Troy, NAPAS).
 */
const RESEAUX =
  /^(?:1\d{14}|1946\d{12,15}|2131\d{11}|2[2-7]\d{14,17}|3[0689]\d{12,17}|31\d{17}|3[47]\d{13}|35\d{14,17}|4(?:\d{12}|\d{15}|\d{17,18})|[56]\d{12,18}|8(?:[12]\d\d|600)\d{12,15}|9\d{15,18})$/;

/** Les cartes de carburant, qui commencent par 7. */
const CARBURANT = /^7\d{15,18}$/;
/** Le début et la longueur d'une vraie carte, de paiement ou de carburant. */
const debutDeCarte = (s: string) => RESEAUX.test(s) || CARBURANT.test(s);

/** Une date à la milliseconde (« 20261226184512123 »), ou des millisecondes écrites en microsecondes : un horodatage, pas un identifiant. */
const HORODATAGE = /^(?:20[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])(?:[01][0-9]|2[0-3])(?:[0-5][0-9]){2}[0-9]{3}|1[6-9][0-9]{11}000)$/;
/**
 * Un identifiant que son préfixe nomme, à sa longueur : compte publicitaire, produit de Google Shopping, SIRET, code-barres,
 * colis, contact Google, brouillon Gmail.
 */
const NOMME = /(?<![A-Z0-9])(?:act_[0-9]{9,17}|shopify_[A-Z]{2}_(?:[0-9]{13,14}_)?[0-9]{13,14}|siret[_=:]?[0-9]{14}|(?:ean|gtin)(?:1[34])?[_=:]?[0-9]{13,14}|1Z[0-9]{16}|people.c[0-9]{17,19}|r[0-9]{17,19})$/i;
/** Un téléphone de treize chiffres après son « + » (Allemagne, Autriche, ou Royaume-Uni avec son zéro). */
const TELEPHONE = /(?<![A-Z0-9])\+4(?:[39][0-9]|40)[0-9]{10}$/i;
/** L'image, la vidéo ou l'animation que Messenger enregistre (« received_1234567890123456.jpeg »), jusqu'au bout de ses chiffres. */
const RECU = /(?<![A-Z0-9_])received_[0-9]{15,17}$/i;
/** La fin de son nom, avec ce qu'y ajoute une copie ou une vignette (« (1) », « -300x225 »). */
const FIN_IMAGE = /^(?: ?\([0-9]{1,3}\)|[ _-][0-9]{1,4}(?:x[0-9]{1,4})?|-scaled)?\.(?:jpe?g|png|gif|webp|mp4)(?![A-Z0-9])/i;
/**
 * Des débuts que `RESEAUX` admet et qui, contre un mot, sont ceux d'identifiants : 1000 (un compte de réseau social ; aucune carte UATP
 * ne commence ainsi), treize à quinze chiffres qui commencent par 5 ou 6 (un code-barres, un SIRET, une commande), plus de seize avec le
 * début d'une Mastercard, qui en a toujours seize (une campagne publicitaire), dix-huit qui commencent par 63 ou 64 (un horodatage .NET,
 * dans chaque lien d'un mail protégé par Outlook), et par 9 ce qui n'est ni Troy ni NAPAS (un suivi de colis).
 */
const DEBUT_IDENTIFIANT = /^(?:1000|[56].{12,14}$|2(?!20[0-4]).{16}|5[1-5].{15}|6[34].{16}$|9(?!704|792))/;
/** Le mot qui nomme une carte, juste devant elle (« card_number= ») : ses chiffres ne sont alors ni un SIRET, ni un code-barres, ni un téléphone. */
const NOMMEE_CARTE = /(?<![A-Z])(?:carte|card|pan)(?:[^A-Z0-9]*(?:number|numero|num|no|nr))?[^A-Z0-9]*$/i;
/** Treize chiffres à la clé d'un code-barres (une photo de produit). */
const codeBarres = (s: string) => s.length === 13 && [...s].reduce((somme, c, i) => somme + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0;
/** Quatorze chiffres dont les neuf premiers, le SIREN, ont aussi leur clé : un SIRET (une facture). Des zéros devant ne la changent pas. */
const siret = (s: string) => s.length === 14 && luhn("0000" + s.slice(0, 9));
/** Seize chiffres, ou une American Express : deux cartes liées par « _ » ne comptent que dans ces longueurs, les plus courantes. */
const COURANTE = /^(?:[0-9]{16}|3[47][0-9]{13})$/;
/** Une suite de lettres et de chiffres, si elle est tout entière en hexadécimal. */
const hexa = (s: string) => (/^[0-9A-F]*$/i.test(s) ? s : "");
/**
 * Une carte collée à un mot (« ref_4111… », « ref%2F4111… », « 4111…CHF »), dans l'un de ses groupes usuels, tous séparés par le même
 * signe, avec le début et la longueur d'une vraie carte. Beaucoup d'identifiants s'écrivent ainsi et gardent leur lecture : ceux que leur
 * début, leur clé ou leur préfixe désigne, une empreinte (au moins huit signes hexadécimaux autour), un nombre à virgule (dix-sept
 * chiffres au plus en tout, sans le zéro de devant), deux longs identifiants liés par « _ » (quinze chiffres ou plus, sauf un horodatage
 * ou une autre carte).
 */
function carteCollee(brut: string, encodes: RegExp): boolean {
  const lu = decoder(brut, encodes);
  // Le décodage peut découvrir un UUID (« %252F279ff18e-… »).
  const t = lu === brut ? lu : sansUuid(lu);
  // Le même texte, un signe nul à la place de chaque signe encodé : là où les deux diffèrent, un signe l'était.
  let codes: string | undefined;
  for (const m of t.matchAll(/(?<![0-9])(?=([0-9]{4,19}(?![0-9])(?:([ .-])[0-9]{1,6}(?![0-9])(?:\2[0-9]{1,6}(?![0-9])){0,3})?))/g)) {
    const groupes = m[1].split(/[ .-]/);
    for (let n = 1, fin = m.index - 1; n <= groupes.length; n++) {
      fin += groupes[n - 1].length + 1;
      const g = groupes.slice(0, n);
      const s = g.join("");
      if (!(formeCarte(g) || g.map((x) => x.length).join() === "4,6,4") || !RESEAUX.test(s) || DEBUT_IDENTIFIANT.test(s) || !luhn(s)) continue;
      const devant = t.slice(Math.max(m.index - 64, 0), m.index);
      const derriere = t.slice(fin, fin + 64);
      if (!/[A-Z_]$/i.test(devant) && !/^[A-Z_]/i.test(derriere)) {
        const autour = [Math.max(m.index - 1, 0), fin];
        codes ??= decoder(brut, encodes, "\0");
        if (codes.slice(...autour) === t.slice(...autour)) continue;
      }
      if (n === 1 && (((codeBarres(s) || siret(s) || TELEPHONE.test(devant + s)) && !NOMMEE_CARTE.test(devant)) || NOMME.test(devant + s) || (RECU.test(devant + s) && FIN_IMAGE.test(derriere)))) continue;
      const empreinte = hexa(/[A-Z0-9]*$/i.exec(devant)![0]) + hexa(/^[A-Z0-9]*/i.exec(derriere)![0]);
      if (empreinte.length >= 8) continue;
      const entier = /(?<![0-9.])([0-9]+)\.$/.exec(devant)?.[1];
      if (entier && entier.replace(/^0+/, "").length + s.length <= 17) continue;
      const liee = /(?<![0-9])([0-9]{15,19})_$/.exec(devant)?.[1] ?? /^_([0-9]{15,19})(?![0-9])/.exec(derriere)?.[1];
      if (!liee || HORODATAGE.test(liee) || (COURANTE.test(s) && COURANTE.test(liee) && RESEAUX.test(liee) && luhn(liee))) return true;
    }
  }
  return false;
}

/** Une carte, sans les zéros devant elle (« 0.00 », ou un numéro complété à gauche) : ils ne changent pas sa clé. */
function deReseau(s: string): boolean {
  const n = s.replace(/^0+/, "");
  return debutDeCarte(n) && luhn(n);
}

/** Une suite de blancs, comme un seul signe : une fin de ligne, une tabulation ou une espace. */
const genreDeBlanc = (blancs: string) => (/[\n\v\f\r\u2028\u2029]/.test(blancs) ? "\n" : blancs.includes("\t") ? "\t" : " ");
const DATE = /^(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19|20)\d\d|(?:19|20)\d\d[./-](?:0?[1-9]|1[0-2])[./-](?:0?[1-9]|[12]\d|3[01]))$/;
const DECIMAL = /^\d+\.\d{1,3}$/;
/** Un seul nombre de treize chiffres ou plus, en groupes de trois, avec ses centimes : aucun montant n'est si grand. */
const GRAND_NOMBRE = /^\s*\d{1,3}(?: \d{3}){4,}\.\d\d\s*$/;
/** Un montant en groupes de trois, avec ses centimes. */
const EN_MILLIERS = /(?<!\S)\d{1,3}(?: \d{3})+\.\d\d(?!\S)/;
/** Un nombre en groupes de trois, avec ses centimes, un montant nul ou deux zéros collés devant lui. */
const APRES_ZEROS = /(?<![\d.])(?:0\.00|00)(\d{1,3}(?: {1,3}\d{3}){4,6})[.,]\d\d(?!\d)/g;
/** Un tel nombre, s'il a le début, la longueur et la clé d'une vraie carte. */
function carteApresZeros(t: string): boolean {
  for (const [, nombre] of t.matchAll(APRES_ZEROS)) {
    const s = nombre.replace(/ /g, "");
    if (debutDeCarte(s) && luhn(s)) return true;
  }
  return false;
}
/** Un téléphone français en tête d'un passage, avec autre chose que des paires après lui : sans son zéro, il a le début d'une carte. */
const TELEPHONE_FRANCAIS = /^0[1-9](?:[ .]\d\d){4}\s(?!(?:\d\d\s)*\d\d?[./-]*$)/;
/**
 * Un mobile en 07 en tête d'un passage, d'un trait ou dans ses groupes usuels (« 079 555 12 34 », « 0721 555 107 », « 07700 900 123 ») :
 * sans son zéro, il a le début d'une carte de carburant.
 */
const MOBILE = /^07(?:\d[ ./-]?\d{3}[ ./-]?\d\d[ ./-]?\d\d|\d\d[ .-]\d{3}[ .-]\d{3}|\d{3} ?\d{3} ?\d{3})\s/;
/**
 * Des valeurs qui se suivent, pas un numéro : une date ou un nombre à décimales y est seul entre des blancs. Entre deux ou
 * trois mots qui n'ont qu'un genre de signe, il faut une date, et deux valeurs s'il n'y a que deux mots : une carte écrite avec des
 * points et coupée une ou deux fois (« 4111.11 », « 11.1111.1111 ») reste lue. `entier` : le passage, ses bouts de mots complétés.
 * `seul` : il n'a aucun nombre autour de lui (seulDans). Ce n'est pas une ligne d'un tableau : un nombre à décimales n'y suffit pas, il en
 * faut deux, ou un montant en groupes de trois.
 */
function valeursVoisines(passage: string, entier: string, seul: boolean): boolean {
  if (GRAND_NOMBRE.test(entier)) return false;
  if (TELEPHONE_FRANCAIS.test(entier) || MOBILE.test(entier)) return true;
  const mots = entier.split(/\s+/);
  const [dates, decimaux] = [DATE, DECIMAL].map((r) => mots.filter((x) => r.test(x)).length);
  if (mots.length > 3 || new Set(passage.replace(/[\d\s]/g, "")).size > 1) return dates > 0 || decimaux > (seul ? 1 : 0) || (seul && EN_MILLIERS.test(entier));
  return dates > 0 && (mots.length > 2 || dates + decimaux > 1);
}
/** Un passage s'arrête à dix-neuf chiffres, parfois au milieu d'une date : ses bouts de mots, à chaque bord, se lisent entiers. */
function motsEntiers(t: string, debut: number, fin: number): string {
  const [a, b] = [Math.max(0, debut - 12), fin + 12];
  while (debut > a && /[\d./-]/.test(t.charAt(debut - 1))) debut--;
  while (fin < b && /[\d./-]/.test(t.charAt(fin))) fin++;
  return t.slice(debut, fin);
}
/**
 * Un passage est-il le seul nombre de son texte, ou de la chaîne qui le porte dans un JSON, à `AUTOUR` signes de part et d'autre ? Dans une
 * liste (« "12", "34" »), les chaînes voisines n'ont pas de chiffre non plus : sinon, c'est une ligne ou une cellule d'un tableau. Le nom du
 * champ suivant d'un objet (« "ligne2": ») n'est pas une voisine.
 */
function seulDans(t: string, debut: number, fin: number): boolean {
  const lus = autour(t, debut, fin);
  const [devant, derriere] = lus.map(([, signe = ""]) => signe.replace(/[\s\\]/g, ""));
  const voisines = devant === ":" ? "" : (devant === "," ? lus[0][2] ?? "" : "") + (derriere === "," && !/^\s*:/.test(lus[1][3] ?? "") ? lus[1][2] ?? "" : "");
  return !/\d/.test(lus[0][0] + lus[1][0] + voisines);
}
/** Les derniers chiffres d'un texte, six au plus, par groupes entiers : une carte a pu être coupée juste après, même par un « \\n » écrit en JSON. */
const PREMIERS_CHIFFRES = /(?<!\d)0*(?:\d(?:[\s./·-]|\\[nrt])*){1,6}$/;
const premiersChiffres = (avant: string) => PREMIERS_CHIFFRES.exec(avant)?.[0] ?? "";
/**
 * Une carte hors des UUID. Dans une ligne ou une cellule, sa forme suffit. À cheval sur plusieurs, ou dans d'autres groupes, les nombres
 * voisins d'un tableau ont la clé une fois sur dix : il lui faut le début et la longueur d'une vraie carte, et dans d'autres groupes, ni
 * date, ni nombre à décimales. Un passage qui a une clé juste se lit aussi avec les chiffres écrits avant lui : c'est parfois le reste
 * d'une carte coupée. `signes` : la lecture signe à signe dont `t` est la dernière lecture ; chaque séparateur y est encore, à la même place.
 * `tableau` : `t` n'est qu'une cellule d'un texte ; d'autres cellules ont-elles des chiffres ?
 */
function carteSeule(t: string, signes?: string, tableau = () => false): boolean {
  let ecrit = signes === undefined ? t : undefined;
  for (const { 0: brut, index } of t.matchAll(/\b(?:\d[ .-]?){13,19}\b/g)) {
    const groupes = [...brut.matchAll(/\d+/g)];
    const chiffres = groupes.map((g) => g[0]);
    const cle = luhn(chiffres.join(""));
    // Des groupes de zéros après un numéro ne changent pas toujours sa clé : il se lit aussi sans eux.
    const dernier = chiffres.findLastIndex((c) => /[1-9]/.test(c));
    for (let i = 0; i < groupes.length; i++)
      for (let j = groupes.length; j > i; j--) {
        const forme = formeCarte(chiffres.slice(i, j));
        const suite = forme || (cle && i === 0 && j > dernier) ? chiffres.slice(i, j).join("") : "";
        if (!suite || !luhn(suite)) continue;
        if (forme && debutDeCarte(suite)) return true;
        ecrit ??= signes!.replace(BLANCS, genreDeBlanc);
        const [debut, fin] = [index + groupes[i].index, index + groupes[j - 1].index + chiffres[j - 1].length];
        // Sur une seule ligne, sa forme suffit, sauf si elle commence comme un téléphone (0) ou une année (19, 20) : une facture, un horodatage.
        if (forme && !/^(?:0|19|20)/.test(suite) && !/[\t\n]/.test(ecrit.slice(debut, fin))) return true;
        const premiers = premiersChiffres(t.slice(Math.max(0, debut - 30), debut));
        for (const { index: k } of `${premiers}0`.matchAll(/\d+/g)) {
          const depuis = debut - premiers.length + k;
          const bords = [depuis + t.slice(depuis, fin).search(/[1-9]/), fin] as const;
          if (deReseau(premiers.slice(k).replace(/\D/g, "") + suite) && !valeursVoisines(ecrit.slice(...bords), motsEntiers(ecrit, ...bords), seulDans(ecrit, ...bords) && !tableau())) return true;
        }
      }
  }
  return false;
}
/**
 * Une carte. Seize chiffres de suite dans un UUID ont une fois sur dix la clé d'une carte : le texte se lit sans ses UUID. Une suite de
 * chiffres qui touche un UUID compte si elle a le début et la longueur d'une vraie carte, dans n'importe quels groupes.
 */
function carteDans(t: string, signes?: string, tableau?: () => boolean): boolean {
  const sans = sansUuid(t, UUID);
  if (carteSeule(sans, signes, tableau)) return true;
  // `UUID` trouve aussi les UUID entiers : s'il n'a rien trouvé, il n'y en a pas.
  const entier = sans === t ? t : sansUuid(t);
  if (carteCollee(entier, ENCODE) || (AVEC_POUR_CENT.test(entier) && carteCollee(entier, ENCODE_SAUF_POUR_CENT))) return true;
  const touche = (debut: number, fin: number) => sans.slice(debut, fin) !== t.slice(debut, fin);
  if (sans === t) return false;
  for (const m of t.matchAll(/\b(?=((?:\d[ .-]?){13,19}\b))/g))
    if (touche(m.index, m.index + m[1].length) && debuts(m[1]).some(([s, n]) => RESEAUX.test(s) && touche(m.index, m.index + n) && luhn(s))) return true;
  return false;
}
/**
 * Huit nombres de trois ou quatre chiffres à la suite, ou plus, séparés par le même signe : une liste (des codes postaux, des quantités),
 * et non une carte. Une liste à espaces n'entame pas un numéro écrit avec un autre signe, juste avant ou juste après elle.
 */
const LISTE = /(?<!\d[./-])\b(?:\d{3,4} {1,3}){7,}\d{3,4}\b(?![./-]\d)|\b\d{3,4}([./-])(?:\d{3,4}\1){6,}\d{3,4}\b/g;
/**
 * Une carte en groupes après un autre nombre (« 26.12.2026 4111 1111 1111 1111 ») : elle se cherche à chaque début de groupe, en
 * 4-4-4-4, 4-6-5 ou 4-6-4, le même signe entre les groupes, avec le début et la longueur d'une vraie carte. Celles qui commencent par
 * 5 ou 6 ont ici seize chiffres ou plus. Dans une ligne ou une cellule seulement (cellules) : une colonne de nombres à quatre chiffres
 * en aurait souvent la forme.
 */
function carteApresNombre(t: string): boolean {
  const sans = t.replace(LISTE, (l) => "|".repeat(l.length));
  for (const m of sans.matchAll(/\b(?=(\d{4}( {1,3}|[./-])(?:\d{6}\2\d{4,5}|\d{4}\2\d{4}(?:\2\d{4})?\2\d{1,4})\b))/g))
    if (debuts(m[1]).some(([s]) => RESEAUX.test(s) && !/^[56]\d{12,14}$/.test(s) && luhn(s))) return true;
  return false;
}

/** Ce qui sépare deux groupes d'un numéro, et une fin de ligne parmi ces signes ; un saut de ligne ou une tabulation s'écrit « \n » ou « \t » en JSON. */
const ENTRE_GROUPES = /^(?:[\s./·-]|\\[nrt]){1,4}$/;
const FIN_DE_LIGNE = /[\n\r]|\\[nr]/;
/** Des groupes de la même taille, huit chiffres au plus, le dernier parfois plus court. */
const reguliers = (l: number[]) => l[0] <= 8 && l.slice(0, -1).every((n) => n === l[0]) && l[l.length - 1] <= l[0];
/** Une date, un nombre à décimales ou un téléphone parmi les mots d'un passage. */
const valeurDans = (mots: string) => TELEPHONE_FRANCAIS.test(mots) || mots.split(/\s+/).some((x) => DATE.test(x) || DECIMAL.test(x));
/**
 * Le numéro d'une carte dont une partie au moins est dans le passage de `debut` à `fin`, ou un IBAN qui commence dans ce passage ou juste
 * avant. La carte a son début, sa longueur et sa clé, dans des groupes réguliers (une fin de ligne a pu en couper un), ou dans d'autres
 * groupes sans date, ni montant, ni téléphone parmi eux. Rien ne se lit avant `depuis`.
 */
function numeroTouche(t: string, ecrit: string, debut: number, fin: number, depuis: number): boolean {
  const [a, b] = [Math.max(depuis, debut - 60), fin + 60];
  const g: { s: string; debut: number; fin: number }[] = [];
  const nombre = /(?<!\d)\d+/g;
  nombre.lastIndex = a;
  for (let m = nombre.exec(t); m && m.index < b; m = nombre.exec(t)) g.push({ s: m[0], debut: m.index, fin: m.index + m[0].length });
  for (let i = 0; i < g.length && g[i].debut < fin; i++) {
    let s = "";
    for (let j = i; j < g.length && s.length + g[j].s.length <= 19; j++) {
      if (j > i && !ENTRE_GROUPES.test(ecrit.slice(g[j - 1].fin, g[j].debut))) break;
      s += g[j].s;
      if (g[j].fin <= debut || s.length < 12 || !debutDeCarte(s) || !luhn(s)) continue;
      const l = g.slice(i, j + 1).map((x) => x.s.length);
      if (reguliers(l) || !valeurDans(motsEntiers(ecrit, g[i].debut, g[j].fin))) return true;
      for (let k = 1; k < l.length; k++)
        if (FIN_DE_LIGNE.test(ecrit.slice(g[i + k - 1].fin, g[i + k].debut)) && reguliers([...l.slice(0, k - 1), l[k - 1] + l[k], ...l.slice(k + 1)])) return true;
    }
  }
  for (const m of t.slice(a, fin).matchAll(/(?<![A-Za-z\d])[A-Za-z]{2}(?=[\s./-]{0,3}\d)/g)) {
    const iban = /^[A-Za-z]{2}(?:[\s./-]{0,3}[A-Za-z\d]){13,32}/.exec(t.slice(a + m.index, a + m.index + 100))?.[0] ?? "";
    if (debuts(iban).some(([s]) => ibanValide(s))) return true;
  }
  return false;
}
/**
 * Les passages à cheval sur deux cellules qui ont la forme et la clé d'une carte, du premier groupe au dernier, comme dans
 * `carteEnCellules`. `cellules` : le texte, un « | » à la place de ce qui sépare deux cellules.
 */
function* aCheval(cellules: string, ecrit: string): Generator<[debut: number, fin: number]> {
  for (const { index } of ecrit.matchAll(/[\t\n](?<=(?<!\d)(?:\d{4}|\d{6})[ .]{0,3}[\t\n])/g)) {
    const [avant] = /[\d .]*$/.exec(cellules.slice(Math.max(0, index - 30), index))!;
    const a = [...avant.matchAll(/\d+/g)];
    const b = [.../^[\d .]*/.exec(cellules.slice(index + 1, index + 31))![0].matchAll(/\d+/g)];
    // Trois à cinq groupes : au-delà, plus de dix-neuf chiffres.
    for (let i = Math.max(0, a.length - 4); i < a.length; i++)
      for (let j = Math.max(0, 2 - a.length + i); j < Math.min(b.length, 5 - a.length + i); j++) {
        const s = [...a.slice(i), ...b.slice(0, j + 1)].map((g) => g[0]);
        if (formeCarte(s) && luhn(s.join(""))) yield [index - avant.length + a[i].index, index + 1 + b[j].index + b[j][0].length];
      }
  }
}
/**
 * Un passage de 13 à 19 chiffres qui a la clé d'une carte et touche un vrai numéro : une carte, même en groupes de deux ou avec des signes
 * mêlés, ou un IBAN. Sans ce numéro, un tel passage n'est que des nombres voisins.
 * `cases` : le passage se cherche dans une ligne ou une cellule, ou à cheval sur deux, comme dans `carteEnCellules`.
 */
function numeroVoisin(brut: string, signes?: string, cases = false): boolean {
  const t = sansUuid(brut, UUID);
  const enCases = cases && signes !== undefined;
  let ecrit = signes === undefined ? t : undefined;
  let passages = t;
  if (enCases) {
    let place = 0;
    ecrit = signes.replace(BLANCS, genreDeBlanc);
    passages = ecrit.split(/[\t\n]/).map((c) => t.slice(place, (place += c.length + 1) - 1)).join("|");
  }
  // Un numéro qui commence avant la fin du passage d'avant a été essayé avec lui.
  let vu = [0, 0];
  const touche = (debut: number, fin: number) => {
    const depuis = debut >= vu[0] ? vu[1] : 0;
    vu = [debut, fin];
    return numeroTouche(t, (ecrit ??= signes!.replace(BLANCS, genreDeBlanc)), debut, fin, depuis);
  };
  for (const { 0: p, index } of passages.matchAll(/\b(?:\d[ .-]?){13,19}\b/g)) if (suitesCarte(p).some(luhn) && touche(index, index + p.length)) return true;
  if (enCases) for (const [debut, fin] of aCheval(passages, ecrit!)) if (touche(debut, fin)) return true;
  return false;
}

/** Les numéros d'assuré d'un genre (assures.ts) ; un numéro seulement possible est masqué par le sas, sans changer la classe. */
const assure = (genre: GenreAssure): Detecteur => ({
  raison: genre,
  trouve: (_, cellules) =>
    cellules.some((t) => {
      for (const n of numerosAssures(t, genre)) if (n.niveau !== "possible") return true;
      return false;
    }),
});

/** Une carte dans le texte seul. Sans ses échappements, le texte se lit ligne à ligne et cellule à cellule (carteEnCellules). */
const CARTE: Detecteur = { raison: "carte", trouve: (ls, cellules) => dansLues((l, signes) => carteDans(l, signes), ls, cellules) };
const VOISIN: Detecteur = { raison: "carte", trouve: (ls, cellules) => dansLues(numeroVoisin, ls, cellules) };

const DETECTEURS: Detecteur[] = [
  { raison: "iban", trouve: chacune(ibanDans) },
  CARTE,
  { raison: "carte", trouve: (_, cellules) => cellules.some((t) => carteApresNombre(t) || carteApresZeros(t)) },
  VOISIN,
  assure("avs"),
  assure("secu-fr"),
  assure("carte-assure"),
  { raison: "ssn-us", trouve: chacune((t) => /\b\d{3}-\d{2}-\d{4}\b/.test(t)) },
  { raison: "mrz", trouve: chacune(mrz) },
  { raison: "cle", trouve: chacune(cleDans) },
  { raison: "vocabulaire", trouve: vocabulaireRecolle },
];

/** La raison d'un texte au-delà de la garde de mémoire de la lecture (LECTURE_MAX, CROISSANCE) : classe A d'office. */
export const RAISON_BORNEE = "lecture-bornee";

/** Un détecteur trouve-t-il dans l'une des lectures d'un texte ? `lu` : ses échappements sont ôtés (carteEnCellules). */
function trouveDans(d: Detecteur, texte: string, { toutes, cellules }: Lues, lu: boolean): boolean {
  if (lu && d === CARTE) return carteEnCellules(texte);
  if (lu && d === VOISIN) return dansLues((l, signes) => numeroVoisin(l, signes, true), toutes, cellules);
  return d.trouve(toutes, cellules);
}

/** Les raisons de classe A d'un texte : chaque détecteur juge chacune de ses lectures (`lectures`). */
function raisonsDe(texte: string, lu = false): string[] {
  const ls = lire(texte);
  if (ls === null) return [RAISON_BORNEE];
  return DETECTEURS.filter((d) => trouveDans(d, texte, ls, lu)).map((d) => d.raison);
}

export interface Classement {
  classe: Classe;
  raisons: string[];
}

/**
 * La classe d'un ensemble de textes. `personnel` : ces textes viennent de la vie du titulaire (toujours vrai pour
 * une requête de l'instance), donc au moins B. `lus` : les mêmes, sans les échappements du JSON qu'ils portent (`lisible`).
 */
export function classer(textes: string[], personnel: boolean, sensibles: string[] = [], lus: string[] = []): Classement {
  const raisons = new Set<string>();
  if (sensibles.length) raisons.add("marque-sensible");
  for (const t of textes) for (const r of raisonsDe(t)) raisons.add(r);
  for (const t of new Set(lus)) if (!textes.includes(t)) for (const r of raisonsDe(t, true)) raisons.add(r);
  if (raisons.size) return { classe: "A", raisons: [...raisons] };
  return { classe: personnel ? "B" : "C", raisons: [] };
}

/** Pour les essais et le contrôle de sortie : un texte contient-il encore une donnée de classe A ? `lu` : comme `classer`. */
export function contientA(texte: string, lu = false): boolean {
  const ls = lire(texte);
  return ls === null || DETECTEURS.some((d) => trouveDans(d, texte, ls, lu));
}

/**
 * Le métier dit par le titulaire (l'onboarding, la question c1 de la séance ; choix de Julien, PR 648) : seul le métier en
 * tête de la valeur ne compte pas (« Médecin - chirurgien », « Infirmière aux urgences », « Avocate - droit de la famille »).
 * Tout le reste se juge comme tout texte, et, dans le doute, compte : un nom de métier, de lieu ou de domaine de la santé et
 * du droit qui ne précise pas ce travail (« Médecin traité par un psychiatre », « Lawyer, divorce pending ») le garde en A.
 *
 * La valeur se lit en morceaux (virgule, point-virgule, parenthèse, « - » entre deux espaces). Le premier commence, après une
 * annonce facultative (« je suis », « ich bin », « I work as »…) et au plus trois qualificatifs, par un ou deux noms de métier ;
 * suivent au plus deux précisions collées (« en droit de la famille », « für Psychiatrie », « à l'hôpital », « im
 * Kantonsspital ») et, s'il y en a, seulement un complément nommé (« de Sion », « in Bern », une année). Un morceau suivant
 * n'est du travail que s'il est fait uniquement d'un métier, d'une précision et d'un complément nommé. Sans métier en tête, la
 * valeur se juge comme tout texte, sa clientèle mise à part (« Fiduciaire spécialisée cabinets médicaux »).
 */
const METIER = String.raw`(?:` + [
  // fr
  String.raw`m[ée]decins?|docteur(?:e|s)?|dr|infirmi(?:er|ère|ere)s?|aides?-soignant(?:e|s|es)?|sages?-femmes?|ost[ée]opathes?|chirurgien(?:ne)?s?|\w*th[ée]rapeutes?|dentistes?|kin[ée]s?|physios?|g[ée]n[ée]ralistes?|psychiatres?|psychologues?|p[ée]diatres?|\w*(?:ologue|iatre)s?|pharmacien(?:ne)?s?|ambulanci(?:er|ère|ere)s?|(?:assistant|secr[ée]taire)e?s? m[ée]dica(?:le|les|ux|l)|avocat(?:e|es|s)?|juristes?|conseill(?:er|ère|ere)s? juridiques?|huissiers?(?: de justice)?|greffi(?:er|ère|ere)s?|juges?|magistrat(?:e|s|es)?|procureur(?:e|s|es)?|notaires?|(?:gardien|surveillant)(?:ne|e)?s? (?:de prison|p[ée]nitentiaires?)`,
  // en
  String.raw`doctors?|physicians?|medics?|gps?|nurses?|midwi(?:fe|ves)|osteopaths?|surgeons?|\w*therapists?|dentists?|psychiatrists?|psychologists?|pediatricians?|\w*ologists?|paramedics?|pharmacists?|medical (?:assistants?|secretar(?:y|ies)|receptionists?)|lawyers?|attorneys?|solicitors?|barristers?|paralegals?|judges?|bailiffs?|court clerks?|legal (?:counsel|advisor|assistant)s?|(?:prison|correctional) (?:guard|officer)s?`,
  // de
  String.raw`\w*ae?rzt(?:in|innen|e|en)?|doktor(?:in)?|\w*pfleger(?:in|innen)?|pflegefach(?:frau|mann|frauen|leute|person|personen)|pflegekraft|pflegekrae?fte|krankenschwester(?:n)?|hebammen?|osteopath(?:in|innen|en)?|chirurg(?:in|innen|en)?|\w*therapeut(?:in|innen|en)?|\w*psychiater(?:in|innen)?|\w*psycholog(?:e|en|in|innen)|\w*olog(?:e|en|in|innen)|apotheker(?:in|innen)?|(?:medizinische[nr]? )?(?:praxisassistent(?:in|innen|en)?|fachangestellte[nr]?)|\w*anwae?lt(?:in|innen|e|en)?|advokat(?:in|innen|en)?|jurist(?:in|innen|en)?|rechtsberater(?:in|innen)?|strafverteidiger(?:in|innen)?|richter(?:in|innen)?|gerichtsvollzieher(?:in|innen)?|gerichtsschreiber(?:in|innen)?|notar(?:in|innen|e)?|gefae?ngnis(?:wae?rter|aufseher|direktor|seelsorger)(?:in|innen)?|justizvollzugsbeamt(?:e|er|en|in|innen)`,
  // it
  String.raw`medic[oi]|medichessa|dottor(?:e|essa|i|esse)|infermier[eia]|ostetric(?:a|o|he|i)|osteopat[ai]|chirurg(?:o|a|hi|he)|\w*terapeut[ai]|\w*terapist[ai]|dentist[ai]|psichiatr[ai]|psicolog[oaie]|\w*olog[oaie]|farmacist[ai]|(?:segretari|assistent)[aeio] medic(?:a|o|he|i)|avvocat(?:o|a|i|e|essa|esse)|divorzist[ai]|penalist[ai]|giurist[aei]|giudic[ei]|cancellier(?:e|a|i)|notai[oa]|agent[ei] penitenziari[oa]`,
].join("|") + `)`;
/** Un lieu de travail nommé, après sa préposition (« à l'hôpital », « im Kantonsspital ») ; jamais une prison. */
const LIEU = String.raw`(?:h[ôo]pita(?:l|ux)|cliniques?|cabinets? m[ée]dica(?:l|ux)|ehpad|urgences|tribuna(?:l|ux)(?: de premi[èe]re instance| cantonal| d'arrondissement| de district| administratif)?|cour d'appel|hospitals?|clinics?|nursing homes?|emergency (?:room|department)|courts?|spitex|\w*spital(?:s)?|\w*klinik(?:en|um)?|krankenhaus|pflegeheim|\w*praxis|notaufnahme|\w*gericht(?:s|e|en|shof)?|ospedal[ei]|clinic[ah]e?|casa di cura|pronto soccorso|tribunal[ei])`;
const PREPOSITION_LIEU = String.raw`(?:(?:[àa] l'|au |aux |[àa] la |dans (?:un |une |le |la |l')|at (?:the |a )|in (?:the |a )|im |am |beim |in der |in einer |in einem |an der |am |all'|al |alla |allo |presso (?:l'|il |la |lo )?|nel |nella |nello |nell')(?:\w+ )?)`;
/** Le domaine du droit, qui suit le métier sans préposition (« Juriste contentieux », « Avocate - droit de la famille »). */
const DOMAINE_DROIT = String.raw`(?:droit (?:de la famille|p[ée]nal|des successions|d'asile|des [ée]trangers|du travail|des affaires|civil|de la sant[ée]|m[ée]dical)|contentieux|divorces?|\w*recht|(?:family|criminal|immigration|employment|divorce|medical|health) law|diritto (?:di famiglia|penale|successorio|dell'immigrazione|del lavoro|civile|sanitario))`;
/** Tout domaine, après une préposition de spécialité (« en oncologie », « für Psychiatrie », « specialized in divorces »). */
const DOMAINE = String.raw`(?:${DOMAINE_DROIT}|\w*(?:olog|iatr)\w*|p[ée]diatrie|sant[ée] mentale|mental health|soins palliatifs|palliative care|scheidung(?:en|srecht)?)`;
const SPECIALITE = String.raw`(?:sp[ée]cialis[ée]e?s? (?:en |dans (?:les |le |la )?|pour )?|specialized in |specialising in |specializing in |handling |spezialisiert auf (?:die |das |den )?|specializzat[oaie] (?:in |nel |nella )?|en |in |f[üu]r |di |of )`;
/** Une précision collée au métier : son domaine ou son lieu de travail. */
const PRECISION = String.raw`(?: ?(?:${SPECIALITE}${DOMAINE}|${DOMAINE_DROIT}|${PREPOSITION_LIEU}${LIEU})(?!\w))`;
const QUALIFICATIF = String.raw`(?:family|criminal|defen[cs]e|immigration|employment|divorce|tax|corporate|trial|personal injury|senior|junior|chief|head|licensed|registered|certified|general|private|public|staff|charge|community|mental health|dental|medical|legal|court|clinical|school|occupational|physical|speech|art|music|veterinary)[ -]`;
/** Un ou deux noms de métier (« Médecin généraliste », « Avvocato divorzista »), après au plus trois qualificatifs. */
const TETE_METIER = String.raw`(?:${QUALIFICATIF}){0,3}${METIER}(?: ${METIER})?(?!\w)`;
/** Ce qui peut suivre une précision : rien, ou un nom propre, une ville, une année (« de Sion », « in Bern », « depuis 2010 »). */
const COMPLEMENT = String.raw`(?: (?:(?:de|du|des|d'|[àa]|au|in|im|am|von|bei|di|at|of|en|depuis|seit|since|dal|dès)(?: |(?<=')))?[\p{Lu}0-9][\p{L}0-9'-]*(?: [\p{Lu}0-9][\p{L}0-9'-]*){0,2})?[ .]*`;
const ANNONCE = /^(?:je suis|j'exerce comme|je travaille (?:comme|en tant que)|en tant que|ich bin|ich arbeite als|arbeite als|als|sono|lavoro come|faccio (?:il|la|l')|i am|i'm|i work as|working as|work as)\s+(?:(?:un|une|ein|eine|einer|a|an|il|la|lo|l'|uno|una)\s+)?/i;
const PREMIER = new RegExp(String.raw`^(${TETE_METIER})((?:${PRECISION}){0,2})(.*)$`, "i");
const SUIVANT = new RegExp(String.raw`^(?:${TETE_METIER}(?:${PRECISION}){0,2}|(?:${PRECISION}){1,2})`, "i");
const FIN_NOMMEE = new RegExp(String.raw`^${COMPLEMENT}$`, "u");
/** Un nom de la santé ou du droit hors de la tête : dans le doute, il compte. */
const DU_TRAVAIL = new RegExp(String.raw`\b(?:${METIER}|${LIEU}|${DOMAINE})(?!\w)|\b(?:prisons?|gefae?ngnis\w*|carcere|justizvollzug\w*)(?!\w)`, "iu");
const CLIENTELE = new RegExp(
  String.raw`\b(?:sp[ée]cialis[ée]e?s?|pour|aupr[èe]s|au service|for|f[üu]r|per|clients?) (?:des |les |de |d'|the |die |i |gli |le )?(?:cabinets? m[ée]dica(?:l|ux)|m[ée]decins|cliniques|h[ôo]pitaux|avocats|[ée]tudes d'avocats|law firms|clinics|hospitals|doctors|lawyers|arztpraxen|kliniken|spitae?ler|anwaltskanzleien|anwae?lte|studi (?:medici|legali)|medici|avvocati|ospedali|cliniche)(?!\w)`,
  "giu",
);
const MORCEAUX_METIER = 20;
const douteux = (t: string) => DU_TRAVAIL.test(t) || contientA(t);

/** Le métier dit par le titulaire contient-il une donnée de classe A, son métier en tête mis à part ? (voir plus haut) */
export function contientAMetier(texte: string): boolean {
  // Sans marques, comme la lecture signe à signe : « Ärztin » se lit « Arztin », ce que les motifs attendent.
  const t = enForme(enForme(texte, "NFKD").replace(MARQUES, ""), "NFC").replace(APOSTROPHES, "'").replace(TIRETS, "-").replace(/\s+/g, " ").trim();
  if (t.length > 600) return contientA(texte);
  const morceaux = t.split(/\s*(?:[,;()\n]|\s-\s|\.\s)\s*/).filter(Boolean);
  if (morceaux.length > MORCEAUX_METIER) return contientA(texte);
  const premier = PREMIER.exec((morceaux[0] ?? "").replace(ANNONCE, ""));
  // Sans métier en tête : comme tout texte, sa clientèle mise à part.
  if (!premier) return contientA(t.replace(CLIENTELE, " "));
  const [, , precisions, reste] = premier;
  // Après une précision, seulement un complément nommé ; sinon la précision et le reste se jugent ensemble. Le complément se
  // lit sans « i » : « [\p{Lu}] » y prendrait aussi les minuscules.
  if (precisions && !FIN_NOMMEE.test(reste) ? douteux(precisions + reste) : douteux(reste)) return true;
  return morceaux.slice(1).some((m) => {
    const tete = SUIVANT.exec(m);
    return !(tete && FIN_NOMMEE.test(m.slice(tete[0].length))) && douteux(m);
  });
}

/**
 * contientA sans le vocabulaire : les formats seuls (un IBAN, une carte, une clé), et toujours la garde de la lecture. Pour
 * les descriptions des outils de MEGGA, qui nomment des workflows et des spécialistes (« litige », « Medical Billing »). `lu` : comme `classer`.
 */
export function contientFormatA(texte: string, lu = false): boolean {
  const ls = lire(texte);
  return ls === null || DETECTEURS.some((d) => d.raison !== "vocabulaire" && trouveDans(d, texte, ls, lu));
}
