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

/** Un concept de santé ou de droit, décliné dans les quatre langues des clients (et l'espagnol, quand il y est). */
interface ConceptA {
  concept: string;
  fr: string;
  en: string;
  de: string;
  it: string;
  es?: string;
}

/**
 * La santé et le droit, un concept par ligne, tenus au même niveau en français, anglais, allemand et italien : un concept
 * ajouté dans une langue l'est dans les quatre (essai : test/classe-a-langues.test.ts).
 *
 * Les motifs sont écrits sans accents : la lecture signe à signe (`lectures`) retire les marques (« Ärztin » y devient
 * « Arztin », « infirmière » « infirmiere »), et \b ne compte pas une lettre accentuée comme une lettre dans le texte tel
 * quel. Seule exception, « disabilità » : sans accent, c'est le verbe « désactive ». La fin d'un mot se lit par (?!\w), qui
 * vaut \b après une lettre ASCII et reste juste après une lettre accentuée.
 *
 * Un mot ambigu seul n'y entre pas, ou seulement dans une tournure sans doute : Gericht (le plat), Recht, Verfahren,
 * Prozess, Praxis, Behandlung, Pflege, Rezept, Anzeige, Richter, Krebs (le crabe, un nom de famille) ; processo, causa,
 * cura, ricetta, paziente, dottore, legale ; patient, droit, juge, santé, clinique ; trial, court, judge, complaint,
 * disabled, aids, custody. Un rendez-vous chez le notaire, le dentiste ou le kiné reste une démarche courante : ni ces
 * métiers ni leurs équivalents n'y sont. Un faux positif renvoie toute une tâche aux modèles maison, ou bloque une action.
 *
 * Chaque motif part d'un début de mot (\b) et ne lit qu'un mot ou une courte tournure depuis là : le temps reste linéaire.
 */
export const CONCEPTS_A: readonly ConceptA[] = [
  // Santé
  {
    concept: "diagnostic",
    fr: String.raw`diagnosti\w*(?! (?:immobilier|[ée]nerg|de performance|technique|amiante|plomb|termites|dpe))`,
    en: String.raw`diagnosed|(?:medical|clinical|psychiatric|cancer|terminal|his|her|my|their) diagnos(?:is|es)`,
    de: String.raw`(?:die|eine|meine|deine|seine|ihre|ihrer|seiner|arztliche[nr]?|medizinische[nr]?) diagnose\w*|diagnose:|diagnostiz\w*`,
    it: String.raw`diagnosi|diagnosticat[oaie]`,
  },
  {
    concept: "ordonnance et médicaments",
    fr: String.raw`ordonnances?|m[ée]dicaments?|antibiotiques?|antid[ée]presseurs?`,
    en: String.raw`prescriptions?|medications?|medicines?|antibiotics?|antidepressants?`,
    de: String.raw`medikament\w*|antibiotik\w*|antidepressiv\w*`,
    it: String.raw`farmac[oi]|antibiotic[oi]|antidepressiv[oi]`,
  },
  {
    concept: "médical",
    fr: String.raw`m[ée]dica\w*|m[ée]decine|(?:probl[èe]mes?|[ée]tat|raisons?) de sant[ée]`,
    en: String.raw`medical\w*|health (?:condition|issues?|problems?|records?)`,
    de: String.raw`medizin\w*|arztlich\w*|gesundheit(?:szustand|sproblem\w*|lich\w*)`,
    it: String.raw`medica|medicina|(?:stato|problemi?|motivi) di salute`,
  },
  {
    concept: "médecin",
    fr: String.raw`m[ée]decins?`,
    en: String.raw`doctors?|physicians?|medics?`,
    de: String.raw`(?:haus|fach|kinder|frauen|augen|ober|chef|assistenz|amts|not)?arzt\w*`,
    it: String.raw`medic[oi]|medichessa`,
  },
  {
    concept: "soignants",
    fr: String.raw`infirmi\w*|aides?-soignant\w*|sages?-femmes?|ost[ée]opathes?|chirurg\w*|p[ée]diatres?|gyn[ée]co(?:logues?)?`,
    en: String.raw`nurses?|nursing (?:home|care)|midwi(?:fe|ves)|osteopaths?|surgeons?|surger(?:y|ies)|pediatricians?|gyn(?:a)?ecologists?|paramedics?`,
    de: String.raw`krankenpfleg\w*|krankenschwester\w*|altenpfleg\w*|pflege(?:fach\w*|kraft\w*|heim\w*|dienst\w*|personal|bedurftig\w*)|spitex|hebamme\w*|osteopath\w*|chirurg\w*|gynakolog\w*`,
    it: String.raw`infermier\w*|badant[ei]|ostetric\w*|osteopat[ai]|chirurg\w*|pediatr[ai]|ginecolog[oaie]`,
  },
  {
    concept: "psychologue et psychiatre",
    fr: String.raw`psychologues?|psychiatr\w*|schizophr\w*`,
    en: String.raw`psychologists?|psychiatr\w*|schizophr\w*`,
    de: String.raw`psycholog(?:e|en|in|innen)|psychiatr\w*|schizophr\w*`,
    it: String.raw`psicolog[oaie]|psichiatr\w*|schizofreni\w*`,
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
    concept: "maladie",
    fr: String.raw`maladies?|malades?`,
    en: String.raw`illness\w*|diseases?|sick (?:leave|note|days?|pay)`,
    de: String.raw`(?!kinderkrankheit)\w*krankheit\w*|erkrank\w*|krank(?:e|er|es|en\w*|geschrieben|meldung\w*|schreibung\w*)?`,
    it: String.raw`malatti\w*|malat[oaie]`,
    es: String.raw`enfermedad\w*`,
  },
  {
    concept: "assurance maladie",
    fr: String.raw`assurances? maladie|lamal`,
    en: String.raw`health insurance|medical insurance`,
    de: String.raw`krankenkasse\w*|krankenversicherung\w*|lamal`,
    it: String.raw`cass[ae] malati|assicurazion[ei] (?:malattia|sanitari[ae])|lamal`,
  },
  {
    concept: "maladies chroniques",
    fr: String.raw`diab[èe]t\w*|alzheimer|parkinson|[ée]pilep\w*|scl[ée]rose en plaques|autis\w*`,
    en: String.raw`diabet\w*|alzheimer'?s?|parkinson'?s?|epilep\w*|multiple sclerosis|autis\w*`,
    de: String.raw`diabet\w*|alzheimer|parkinson|epilep\w*|multiple sklerose|autis\w*`,
    it: String.raw`diabet\w*|alzheimer|parkinson|epiless\w*|sclerosi multipla|autis\w*`,
  },
  {
    concept: "cancer",
    fr: String.raw`cancers?|tumeurs?|leuc[ée]mi\w*`,
    en: String.raw`cancers?|tumou?rs?|leuka?e?mi\w*`,
    de: String.raw`tumor\w*|leukami\w*|(?:brust|darm|lungen|haut|prostata|blut|magen|knochen|gebarmutterhals|bauchspeicheldrusen|hoden|eierstock)krebs|krebs(?:erkrank\w*|diagnose|patient\w*|behandlung|therapie|zell\w*|vorsorge|leiden)|(?:hat|habe|hast|hatte|an|gegen) krebs`,
    it: String.raw`cancro|tumor[ei]|leucemi\w*`,
  },
  {
    concept: "dépression et santé mentale",
    fr: String.raw`d[ée]pressi(?!on (?:atmosph|tropical))(?:on|ons|f|ve|ves)|suicid\w*`,
    en: String.raw`depressi(?:on(?! (?:atmosph|tropical))|ons|ve)|depressed|suicid\w*`,
    de: String.raw`depressi(?:on(?! (?:atmosph|tropical))|onen|v\w*)|suizid\w*|selbstmord\w*`,
    it: String.raw`depression[ei](?! (?:atmosf|tropical))|depress[oa]|suicid\w*`,
  },
  {
    concept: "grossesse",
    fr: String.raw`grossesses?|enceintes?(?! (?:bluetooth|connect|portable|acoustique|sans fil|sonore|hi-?fi))|avortements?|fausses? couches?|ivg`,
    en: String.raw`pregnan\w*|abortions?|miscarriages?`,
    de: String.raw`schwanger\w*|abtreibung\w*|fehlgeburt\w*`,
    it: String.raw`incinta|gravidanz[ae]|abort[oi]`,
    es: String.raw`embarazada`,
  },
  {
    concept: "hospitalisation",
    fr: String.raw`hospitalis\w*|h[ôo]pita(?:l|ux)`,
    en: String.raw`hospitali[sz]\w*|hospitals?`,
    de: String.raw`hospitalisi\w*|spital(?:er|ern|s|aufenthalt|eintritt)?|krankenhaus\w*|klinik(?:um|aufenthalt)?`,
    it: String.raw`ospedal\w*|ricoverat[oaie]|ricovero (?:in|ospedaliero)`,
  },
  {
    concept: "séropositivité",
    fr: String.raw`s[ée]ropositi\w*|vih|sida`,
    en: String.raw`hiv`,
    de: String.raw`hiv-positiv\w*|hiv`,
    it: String.raw`sieropositiv[oaie]|hiv`,
  },
  {
    concept: "handicap",
    fr: String.raw`handicap\w*|invalidit[ée]`,
    en: String.raw`disabilit(?:y|ies)|invalidity`,
    de: String.raw`behinderung\w*|schwerbehindert\w*|invaliditat\w*`,
    // « disabilità » avec son accent seulement : sans lui, c'est le verbe (« disabilita la notifica »).
    it: String.raw`disabilit[àÀ]|disabil[ei]|invalidit[àÀ]`,
  },

  // Droit
  {
    concept: "avocat",
    fr: String.raw`avocat(?:e|es|s)?|juristes?|conseill(?:er|ère|ere)s? juridiques?`,
    en: String.raw`lawyers?|attorneys?|solicitors?|barristers?|paralegals?|legal (?:counsel|advisor)`,
    de: String.raw`\w*anwalt\w*|advokat\w*|jurist(?:in|innen|en)?|rechtsberat\w*`,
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
    fr: String.raw`proc[èe]s(?![- ]verba)|judiciair\w*|prud.?hom\w*`,
    en: String.raw`lawsuits?|sued|court (?:case|hearing|order|date|ruling)s?|in court|courtroom|judicial\w*|subpoena\w*`,
    de: String.raw`(?:gerichts|straf|zivil)prozess\w*|(?:straf|ermittlungs|gerichts|zivil)verfahren\w*|gerichtlich\w*|gerichts(?:termin|verhandlung|urteil|beschluss|kosten|akte)\w*`,
    it: String.raw`processo (?:penale|civile)|causa (?:legale|civile|penale|di divorzio)|(?:fare|fatto|faccio|fa) causa|giudiziari\w*|giudizial[ei]`,
    es: String.raw`demanda judicial`,
  },
  {
    concept: "tribunal",
    fr: String.raw`tribunal\w*|juge (?:d'instruction|des enfants|aux affaires familiales)|devant (?:le|la) juge`,
    en: String.raw`tribunal\w*`,
    de: String.raw`vor gericht|(?:amts|bezirks|land|kantons|ober|bundes|arbeits|familien|straf|zivil|verwaltungs|schieds|sozial|jugend|appellations|kriminal)gericht\w*|gericht (?:hat|hatte) (?:entschieden|geurteilt|verurteilt|abgewiesen|festgestellt|angeordnet)|gericht (?:entschied|urteilte|verurteilte|ordnete)`,
    it: String.raw`tribunal[ei]|giudic[ei]`,
  },
  {
    concept: "plainte",
    fr: String.raw`plaintes?`,
    en: String.raw`pressed charges|criminal (?:charges?|complaint)`,
    de: String.raw`klage|klagen|anklage\w*|sammelklage\w*|klageschrift\w*|verklag\w*|strafanzeige\w*|anzeige (?:erstattet|erstatten|gegen)`,
    it: String.raw`denunci[ae](?! dei redditi)|querel[ae]`,
  },
  {
    concept: "litige",
    fr: String.raw`litiges?|contentieux`,
    en: String.raw`litigation`,
    de: String.raw`rechtsstreit\w*`,
    it: String.raw`litigi|litigio|contenzios[oi]`,
  },
  {
    concept: "mise en demeure",
    fr: String.raw`mises? en demeure`,
    en: String.raw`cease and desist`,
    de: String.raw`abmahnung\w*`,
    it: String.raw`diffida|messa in mora`,
  },
  {
    concept: "garde à vue",
    fr: String.raw`garde [àa] vue|mis(?:e)? en examen|inculp\w*|incarc[ée]r\w*|d[ée]tention provisoire|en prison`,
    en: String.raw`arrested|in custody|police custody|indicted|incarcerat\w*|jailed|in prison|prison sentence`,
    de: String.raw`festgenommen|verhaftet\w*|untersuchungshaft|polizeigewahrsam|gefangnis\w*|haftstrafe\w*|angeklagt\w*`,
    it: String.raw`arrestat[oaie]|custodia cautelare|fermo di polizia|in carcere|carcerat[oaie]|imputat[oaie] (?:di|per)|l['’]imputat[oa]`,
  },
  {
    concept: "condamnation",
    fr: String.raw`condamn\w*|casier judiciaire`,
    en: String.raw`convicted|sentenced to|criminal record`,
    de: String.raw`verurteil\w*|vorbestraft\w*|strafregister\w*|strafbefehl\w*`,
    it: String.raw`condann\w*|fedina penale`,
  },
  {
    concept: "divorce et famille",
    fr: String.raw`divorc\w*|pension alimentaire|droit de garde|garde (?:altern[ée]e|exclusive)|droit (?:de la famille|p[ée]nal|des successions|d'asile|des [ée]trangers)`,
    en: String.raw`divorc\w*|alimony|child support|child custody|custody (?:battle|hearing|dispute)|family law|criminal law|immigration law`,
    de: String.raw`scheidung\w*|geschieden\w*|sorgerecht\w*|unterhalts(?:zahlung|pflicht|klage|beitrag|anspruch)\w*|(?:familien|straf|erb|scheidungs|asyl|auslander|migrations)recht\w*|asyl(?:antrag|verfahren|gesuch)\w*`,
    it: String.raw`divorzi\w*|separazione (?:legale|consensuale|giudiziale)|assegno di mantenimento|affidamento (?:dei figli|condiviso|esclusivo)|diritto (?:di famiglia|penale|successorio|dell['’]immigrazione)`,
  },
  {
    concept: "succession",
    fr: String.raw`testaments?(?! to )|h[ée]riti(?:er|ers|ère|ere|ères|eres)|la succession(?! d)|succession de (?:mon|ma|son|sa|leur|feu)|d[ée]claration de succession|droits de succession`,
    en: String.raw`testaments?(?! to )|probate|last will|inheritance tax`,
    de: String.raw`testament(?:e|en|s|arisch\w*)?(?! to )|erbschaft\w*|erbschein\w*|erbvertrag\w*|erbteil\w*|erbschaftssteuer\w*`,
    it: String.raw`testament[oi]|eredi (?:legittimi|testamentari)|successione (?:ereditaria|legittima|testamentaria)|dichiarazione di successione`,
  },
];

const MOTS_A = [
  // Santé et droit (CONCEPTS_A). Le début d'un mot par \b, sa fin par (?!\w).
  ...CONCEPTS_A.map((c) => new RegExp(String.raw`\b(?:${[c.fr, c.en, c.de, c.it, c.es].filter(Boolean).join("|")})(?!\w)`, "i")),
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
    const p = s.slice(i, j).normalize("NFKD").replace(MARQUES, "").normalize("NFKC").replace(CHIFFRES_AUTRES, chiffreAscii).replace(TIRETS, "-");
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
 * imitent le latin, ou un numéro espacé signe par signe, ne sont pas reconnus.
 *
 * Un texte en ASCII visible, sans blancs répétés, sans « - » entre deux chiffres ni « / » entre deux lettres ou chiffres
 * (ASCII_VISIBLE, A_RELIRE) a une seule lecture : chaque étape le laisse tel quel (aucun invisible, aucune marque, NFKD et
 * NFKC sans effet sur l'ASCII, « - » est déjà le tiret lu, son seul blanc est l'espace, jamais doublée).
 */
export function lectures(t: string, borne = CROISSANCE * t.length + MARGE): readonly string[] | null {
  if (t.length > LECTURE_MAX) return null;
  if (ASCII_VISIBLE.test(t) && !A_RELIRE.test(t)) return [t];
  const signes = lectureDesSignes(t, borne);
  if (signes === null) return null;
  const separes = signes.replace(TIRET_ENTRE_CHIFFRES, " ").replace(BARRE_ENTRE, " ").replace(BLANCS, " ");
  return [...new Set([t, signes, separes])];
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
  { raison: "mrz", trouve: mrz },
  { raison: "cle", trouve: cleDans },
  { raison: "vocabulaire", trouve: (t) => MOTS_A.some((r) => r.test(t)) },
];

/** La raison d'un texte au-delà de la garde de mémoire de la lecture (LECTURE_MAX, CROISSANCE) : classe A d'office. */
export const RAISON_BORNEE = "lecture-bornee";

/** Les raisons de classe A d'un texte : chaque détecteur juge chacune de ses lectures (`lectures`). */
function raisonsDe(texte: string): string[] {
  const ls = lectures(texte);
  if (ls === null) return [RAISON_BORNEE];
  return DETECTEURS.filter((d) => ls.some(d.trouve)).map((d) => d.raison);
}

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
  for (const t of textes) for (const r of raisonsDe(t)) raisons.add(r);
  if (raisons.size) return { classe: "A", raisons: [...raisons] };
  return { classe: personnel ? "B" : "C", raisons: [] };
}

/** Pour les essais et le contrôle de sortie : un texte contient-il encore une donnée de classe A ? */
export function contientA(texte: string): boolean {
  const ls = lectures(texte);
  return ls === null || DETECTEURS.some((d) => ls.some(d.trouve));
}

/**
 * contientA sans le vocabulaire : les formats seuls (un IBAN, une carte, une clé), et toujours la garde de la lecture. Pour
 * les descriptions des outils de MEGGA, qui nomment des workflows et des spécialistes (« litige », « Medical Billing »).
 */
export function contientFormatA(texte: string): boolean {
  const ls = lectures(texte);
  return ls === null || DETECTEURS.some((d) => d.raison !== "vocabulaire" && ls.some(d.trouve));
}
