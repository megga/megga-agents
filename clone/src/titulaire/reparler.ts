// Une personne oubliée dont le titulaire reparle (choix de Julien du 23.12.2026) : elle revient, confirmée, et ses refus se
// lèvent, les siens seulement. Seuls comptent les mots de sa demande, jamais ce que le modèle tient du fil. Et ce qui, dans un
// texte, nomme une personne qu'il oublie (nommeur).

import { enForme } from "../../commun/formes-unicode";
import { changerRefus, clePersonne, enVigueur, estNom, formeDe, lienLu, nomRange, nomSeul, normalCourriel, prenomClair, prenomConnu, refuses, sansTitre, titre, titresColles, titresVont } from "./extraction";
import type { Magasin } from "./magasin";

const motsDuNom = (nom: string) => nomSeul(sansTitre(nom)).split(" ");

/** Un mot d'un texte, sans accents, ce qui le sépare du précédent, et le signe qui le suit. */
type Mot = { mot: string; bas: string; avant: string; apres: string };
/** Les mots d'un texte ; ceux d'une adresse ne comptent pas. */
function motsLus(t: string): Mot[] {
  const texte = titresColles(enForme(t, "NFD").replace(/\p{M}/gu, "")).replace(/(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/gu, " ");
  let fin = 0;
  return [...texte.matchAll(/[\p{L}\p{N}]+/gu)].map(({ 0: mot, index }) => {
    const avant = texte.slice(fin, index);
    fin = index + mot.length;
    return { mot, bas: mot.toLowerCase(), avant, apres: texte[fin] ?? "" };
  });
}
const majuscule = (x: Mot) => /^\p{Lu}/u.test(x.mot);
const minuscule = (x: Mot) => /^\p{Ll}/u.test(x.mot);
/** Un nom de famille en capitales : « DURAND Paul ». */
const capitales = (x: Mot) => /^\p{Lu}{2,}$/u.test(x.mot);
/** Une minuscule écrite à une espace près : la phrase continue. */
const continue_ = (x?: Mot) => !!x && /^[^\S\n]+$/.test(x.avant) && minuscule(x);
const elidee = (x: Mot) => /['’]/.test(x.apres);
/** « M » derrière une initiale ou un prénom : « J.-M. Durand », « John M. Keller ». */
const initiale = (lus: Mot[], i: number) => {
  const [devant, m] = [lus[i - 1], lus[i]];
  if (!devant || m.mot !== "M") return false;
  if (/^\p{Lu}$/u.test(devant.mot)) return /^\.?(?:[^\S\n]*|[-\u2010\u2011])$/.test(m.avant);
  return prenomConnu(devant.bas) && /^[^\S\n]+$/.test(m.avant);
};
/** Un titre abrégé d'une ou deux lettres veut sa majuscule : pas « me ». */
const titreLu = (lus: Mot[], i: number) => i >= 0 && !!titre(lus[i].bas, lus[i].apres === ".") && !initiale(lus, i) && (lus[i].bas.length > 2 || majuscule(lus[i]));
/** Une phrase, ou un paragraphe, finit-elle devant ce mot ? Pas au point d'une initiale ni d'un titre abrégé. */
const coupe = (lus: Mot[], i: number) => {
  const abrege = i > 0 && lus[i].avant[0] === "." && (lus[i - 1].mot.length === 1 || (lus[i - 1].mot.length < 5 && titreLu(lus, i - 1)));
  return !abrege && /[.!?…]["'»”’)\]]*\s|\n\s*\n/.test(lus[i].avant);
};

/** Ces mots, côte à côte dans une même phrase, dans un ordre ou l'autre, là où `accepte` le veut. */
function cotes(lus: Mot[], mots: string[], accepte: (i: number) => boolean = () => true): boolean {
  const forme = [...mots].sort().join(" ");
  return lus.some((_, i) => {
    const ici = lus.slice(i, i + mots.length);
    return ici.map((x) => x.bas).sort().join(" ") === forme && !ici.some((_, j) => j > 0 && coupe(lus, i + j)) && accepte(i);
  });
}

/** Ce qui sépare deux noms d'une liste : une virgule, une barre, une ligne, un tiret entre espaces. */
const SEPARE = /[^\s.'’\-\u2010\u2011]|\n|\s-\s/u;
/**
 * Le nom de l'un puis le prénom du suivant, dans une liste ? « Claire Durand, Paul Martin » n'est pas Paul Durand : séparés ou
 * retournés, ces mots ont un autre nom juste devant ou juste derrière. Devant, sans rien qui les sépare, un prénom seulement
 * (« Voir Durand Paul »). Dans l'ordre, une virgule derrière un prénom connu en fait deux (« Paul, Martin et Julie »), et un autre
 * prénom devant, à une espace près, dit quelqu'un d'autre (« Hans Peter Müller » n'est pas Peter Müller).
 */
function deuxNoms(lus: Mot[], i: number, mots: string[]): boolean {
  const ici = lus.slice(i, i + mots.length);
  const separes = ici.some((x, j) => j > 0 && SEPARE.test(x.avant));
  const enOrdre = ici.every((x, j) => x.bas === mots[j]);
  const [devant, derriere] = [lus[i - 1], lus[i + mots.length]];
  if (enOrdre && !separes) return !!devant && /^[^\S\n]+$/.test(lus[i].avant) && prenomConnu(mots[0]) && (majuscule(devant) ? prenomConnu : prenomClair)(devant.bas);
  if (enOrdre && prenomConnu(mots[0]) && ici.some((x, j) => j > 0 && /[,;/|]/.test(x.avant))) return true;
  const nom = (x: Mot) => majuscule(x) && !SALUTS.has(x.bas);
  return (
    (!!devant && (/^\.?[^\S\n]+$/.test(lus[i].avant) || lie(lus[i])) && !coupe(lus, i) && (prenomConnu(devant.bas) || (separes && nom(devant)))) ||
    (!!derriere && /^[^\S\n]+$/.test(derriere.avant) && nom(derriere) && !(capitales(ici[0]) && !capitales(derriere)))
  );
}

/** Un nom écrit dans un des messages de la demande. */
const estEcrit = (nom: string, demande: readonly string[] = []): boolean => {
  const mots = motsDuNom(nom);
  return demande.map(motsLus).some((lus) => cotes(lus, mots, (i) => !deuxNoms(lus, i, mots)));
};
/** Un lien, mot à mot : rien ne s'y lit comme un titre ou une société. */
export const lienEcrit = (lien: string, demande: readonly string[] = []): boolean => demande.some((t) => cotes(motsLus(t), motsLus(lien).map((x) => x.bas)));

/** Une adresse, apostrophe comprise (« o'brien@… ») ; derrière une élision (« d'anne@… »), les deux lectures. */
const ADRESSE = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const ELISION = /^(?:'|(?:[cdjlmnst]|(?:jus|lors|puis|quoi)?qu|un|(?:[dn]e|a|da|su)ll)')/;
const adressesLues = (t: string) => [...normalCourriel(t).replaceAll("’", "'").matchAll(ADRESSE)].flatMap(([a]) => [a, a.replace(ELISION, "")]);

type Fiche = { ecrit: string; courriel: string | null; confirme: number; source: string };
/** Tirée d'un reçu et pas confirmée, une fiche ne compte pas pour son nom : n'importe qui signe ainsi. */
export const duRecu = (p: Pick<Fiche, "confirme" | "source">) => !p.confirme && p.source === "gmail_recus";

/** Une initiale ou un article ne nomme personne : « P. Durand » n'est pas dans « P.S. », ni « M. Le Goff » dans « Le devis ». */
const SANS_NOM = /^(?:.|et|und|and|le|la|les|de|du|des|the|el|los|las|al|der|die|das|den|von)$/u;
/** Les petits mots d'un nom, écrits sans majuscule (« Banque de Genève », « Bank of Ireland »). */
const PETIT = new RegExp(`${SANS_NOM.source}|^(?:of|au|aux|en|di|da|del|della|do|dos|van|zu|pour|for)$`, "u");
/** Ce qui salue ou remercie : le mot d'après est une personne, sauf A_TOUS (« Hallo Team »). */
const SALUTS = new Set(
  [
    "salut|bonjour|rebonjour|bonsoir|coucou|cher|chere|chers|cheres|merci|merci beaucoup|merci bien|merci encore|grand merci",
    "hello|hi|hey|dear|thanks|many thanks|thanks again|thank you|good morning|good afternoon|good evening",
    "hallo|hoi|moin|servus|gruezi|liebe|lieber|geehrte|geehrter|geehrten|danke|vielen dank|besten dank|herzlichen dank|guten tag|guten morgen|guten abend",
    "ciao|salve|caro|cara|grazie|grazie mille|mille grazie|buongiorno|buonasera",
    "hola|querido|querida|estimado|estimada|gracias|muchas gracias|buenos dias|buenas tardes|buenas noches",
    "ola|obrigado|obrigada|muito obrigado|muito obrigada|bom dia|boa tarde|boa noite",
  ].flatMap((l) => l.split("|")),
);
const A_TOUS = /^(?:team|equip[eoa]|squadra|tous|toutes|tutti|todos|all|alle|everyone|zusammen|miteinander|sir|madam|messieurs|mesdames|damen|herren|clients?|clientes?)$/;
/** Des prénoms qui, derrière un salut, ouvrent aussi une phrase (« Thanks Will be there », « Grazie Sarà pronto », « Merci Grâce à vous »). */
const PRENOMS_OUVRANTS = new Set(["will", "sara", "grace", "mia", "leo", "otto", "ella"]);
/**
 * Ce qui ouvre une phrase, derrière un salut et un nom, et n'est pas un nom de famille (« Hallo Hans Der Termin passt »). Les
 * particules n'y sont pas (« Salut Paul Le Goff »).
 */
const OUVRE = new Set(
  [
    "der|die|das|dem|den|ein|eine|einen|im|am|an|auf|aus|bei|beim|mit|nach|zur|zum|ich|wir|sie|es|ihr|ihre|ihren|mein|meine|unser|unsere|dein|deine|euer|ja|nein|gerne|gern|super|passt|anbei|leider|heute|nachste|nachsten|alles|kein|keine|konnen|konnten|haben|sind",
    "un|une|je|tu|il|elle|on|nous|mon|ma|mes|ton|ta|tes|votre|vos|notre|nos|ce|cet|cette|ces|oui|non|parfait|entendu|voici|voila|bien|tres|en|dans|pour|avec|si|et",
    "una|si|no|perfetto|perfecto|certo|ottimo|bene|ecco|per|con|domani|oggi|mi|il|gli",
    "the|you|your|our|my|this|that|yes|ok|okay|sure|please|perfect|great|noted|done|sorry|attached|here|we|it",
  ].flatMap((l) => l.split("|")),
);
/** Devant son propre nom, le titulaire finit sa lettre (« bien à vous Camille Roux ») ou se présente (« c'est Camille Roux »). */
const FINIT = /^(?:vous|toi|avance|cordialement|amicalement|sincerement|salutations|yours|sincerely|regards|grusse?n?|saluti|cordialmente|saludos?|atentamente|cumprimentos|abracos?)$/;
const SE_PRESENTE = /^(?:suis|est|ici|appelle|soussignee?|bientot|demain|am|is|bin|ist|heisse|sono|e|soy|es|sou)$/;
/** « Votre conseillère Camille Roux » : le titulaire parle de lui. */
const A_VOUS = /^(?:votre|your|ihre?|vostr[oa]|su|voss[oa])$/;
/** Un salut ou un merci s'écrit-il là ? */
const salut = (lus: Mot[], i: number) => i < lus.length && (SALUTS.has(lus[i].bas) || (i + 1 < lus.length && SALUTS.has(`${lus[i].bas} ${lus[i + 1].bas}`)));
const salue = (lus: Mot[], i: number) => i > 0 && (SALUTS.has(lus[i - 1].bas) || (i > 1 && SALUTS.has(`${lus[i - 2].bas} ${lus[i - 1].bas}`)));

/** Un titre qui dit un homme ou une femme ; « Dr » ou « Me » ne contredit ni l'un ni l'autre. */
const GENRES = new Map([["m", "m"], ["mme", "f"], ["mlle", "f"]]);
const genres = (mots: string[]) => mots.flatMap((x) => GENRES.get(titre(x) ?? "") ?? []);
/** Entre deux titres : « M. et Mme Roux ». */
const LIAISON = /^(?:et|und|and|e|y)$/;
const genresDe = (nom: string) => {
  const mots = motsLus(nom).map((x) => x.bas);
  return genres(mots.slice(0, mots.findIndex((x) => !titre(x) && !LIAISON.test(x))));
};
/** Où commencent les titres écrits juste devant ce mot, même en minuscules avec leur point (« m. roux »). */
function debutTitres(lus: Mot[], i: number): number {
  let j = i;
  while (j > 0 && /^\.?[^\S\n]*$/.test(lus[j].avant) && !coupe(lus, j) && (titreLu(lus, j - 1) || LIAISON.test(lus[j - 1].bas) || (!!titre(lus[j - 1].bas) && lus[j].avant[0] === "."))) j--;
  return j;
}
/** Un trait d'union devant ce mot : « Pierre », dans « Jean-Pierre ». */
const lie = (x?: Mot) => /^[-\u2010\u2011]$/.test(x?.avant ?? "");

const lettre = (x: string) => /^\p{L}$/u.test(x);
/** Les lettres seules d'un nom qui n'en sont pas des initiales : « Jeanne d'Arc », « José Ortega y Gasset ». */
const lettresLiees = (nom: string): string[] =>
  motsLus(nom).filter((x, i) => lettre(x.bas) && (elidee(x) || (/^[eiy]$/.test(x.bas) && i > 0 && /\s/.test(x.apres)))).map((x) => x.bas);

/** Des mots qui nomment une personne ; tous ceux de son nom, son prénom, ses lettres qui ne sont pas des initiales, et ce que disent ses titres. */
type Forme = { mots: string[]; nom: string[]; premier: string[]; liees: string[]; genres: string[] };
/**
 * Écrits ici, nomment-ils quelqu'un d'autre, ou personne ? « M. Roux » pour Mme Roux, « Jean-Pierre » ou « Saint-Jean » pour Jean ; une
 * initiale est une majuscule sans apostrophe derrière, et une lettre qui est aussi un mot a son point (« Marc A. », pas « A Marc de voir »).
 */
function unAutre(lus: Mot[], i: number, { mots, premier, liees, genres: siens }: Forme): boolean {
  const fin = i + mots.length;
  const initiales = lus.slice(i, fin).filter((x) => lettre(x.bas) && !/^\p{Ll}/u.test(x.mot) && !elidee(x) && (x.apres === "." || !/[aeiouy]/.test(x.bas))).length;
  if (initiales < mots.filter((x) => lettre(x) && !liees.includes(x)).length) return true;
  if ((i > 0 && lie(lus[i]) && premier.includes(lus[i].bas)) || (lie(lus[fin]) && premier.includes(lus[fin - 1].bas))) return true;
  const ecrits = siens.length ? genres(lus.slice(debutTitres(lus, i), i).map((x) => x.bas)) : [];
  return ecrits.length > 0 && !ecrits.some((x) => siens.includes(x));
}
/**
 * Le mot écrit là, à une espace près, est-il un autre nom ? « Salut Paul Martin », « M. Durand Martin » ; pas l'initiale d'un des
 * `siens` (« Salut Paul D. »). Un exemple est gardé sans ses fins de ligne : derrière un salut, un mot suivi d'une minuscule, ou qui
 * salue, remercie ou ouvre une phrase (OUVRE), n'en est pas un (« Salut Paul Merci pour ton mail »).
 */
function autreNom(lus: Mot[], i: number, siens: string[], salue: boolean): boolean {
  const [x, apres] = [lus[i], lus[i + 1]];
  if (!x || !majuscule(x) || !/^[^\S\n]+$/.test(x.avant)) return false;
  if (siens.some((y) => (lettre(x.bas) ? y[0] : y) === x.bas)) return false;
  return !salue || !(salut(lus, i) || OUVRE.has(x.bas) || (apres && /^(?:[^\S\n]+|['’])$/.test(apres.avant) && minuscule(apres)));
}

/**
 * Ce qui nomme une de `siennes` dans un texte. Un mot seul ne nomme personne (choix de Julien du 24.12.2026) ; comptent :
 * - son nom entier, avec ses majuscules (« Service Client »), sauf dans l'ordre si son prénom n'est rien d'autre (« paul durand ») ;
 *   pas à cheval sur deux noms d'une liste (deuxNoms), ni sur les mots d'une phrase (ecrite) ;
 * - d'un nom de trois mots ou plus, son prénom et un de ses noms de famille (« Juan García ») ;
 * - un titre et un de ses noms de famille (« M. Durand ») ;
 * - son prénom, ou le premier mot de son nom, derrière un salut (« Salut Paul ») ; un mot qui n'est pas sûrement un prénom, ou qui
 *   ouvre aussi une phrase, seulement si rien ne le suit de près (« Merci Contact pris ce matin ») ;
 * - son adresse.
 * Les trois du milieu ne comptent pas devant un autre nom (autreNom), et le nom de famille demande un nom qui soit sûrement celui
 * d'une personne : un titre, une initiale, un prénom connu. Jamais ce qui nomme quelqu'un d'autre (unAutre), ni ce qu'une des
 * `autres` porte aussi, ou le `titulaire`, qui signe de ses noms. Des initiales seules (« P. S. ») ne comptent que par l'adresse.
 * D'un reçu, le nom entier, toujours avec ses majuscules, s'il commence par un prénom connu ou une initiale, ou l'adresse : n'importe
 * qui signe comme il veut, et une autre fiche de reçu au même nom le garde aussi. Un titre ou un salut seul (« Madame ») ne nomme
 * personne.
 * Une fiche au prénom du `titulaire` (son prénom d'abord, puis ses noms affichés) est peut-être la sienne : son nom entier, ou son titre
 * et son nom, ne comptent pas là où il signe (deLui). Celle dont le nom commence par un des siens (« Camille Roux Architecte ») est la
 * sienne : ce nom entier ne compte jamais.
 */
export function nommeur(siennes: readonly Fiche[], autres: readonly Fiche[], titulaire: readonly string[]): (texte: string) => boolean {
  const restent = [...titulaire, ...autres.filter((p) => !duRecu(p)).map((p) => p.ecrit)].map(motsDuNom);
  const recus = autres.filter(duRecu).map((p) => motsDuNom(p.ecrit));
  const seules = <T extends Forme & { dite: boolean }>(l: T[]) =>
    l.filter(({ mots, dite }) => mots.length > 0 && !SANS_NOM.test(mots.join(" ")) && !(dite ? restent : [...restent, ...recus]).some((siens) => mots.every((x) => siens.includes(x))));
  const prenom = motsDuNom(titulaire[0] ?? "");
  const affiches = titulaire.slice(1).flatMap((nom) => nom.split(/[|()]|\s[-–—/:]\s/).map(motsDuNom));
  const aSonPrenom = (nom: string[]) => nom.length > prenom.length && prenom.every((x) => nom.includes(x));
  // « Camille Roux » dit son nom de famille ; « Camille R. », « Camille du Garage » et « Camille | Garage », non.
  const inconnu = !affiches.some((nom) => aSonPrenom(nom) && nom.length <= prenom.length + 2 && !nom.some((x) => PETIT.test(x)));
  const lues = siennes.flatMap((p) => {
    const ecrit = sansTitre(p.ecrit);
    const nom = motsDuNom(ecrit);
    if (nom.every((x) => /^\p{Script=Latin}$/u.test(x)) || nom.every((x) => titre(x) || SALUTS.has(x) || A_TOUS.test(x) || LIAISON.test(x))) return [];
    const titree = nomRange(p.ecrit) !== ecrit;
    const dite = !duRecu(p);
    // « Mme Martin » n'a pas de prénom, « M. Le Goff » et « P. Durand » non plus.
    const debut = titree && nom.length === 1 ? [] : motsDuNom(ecrit.trim().split(" ")[0]);
    const premier = SANS_NOM.test(debut.join(" ")) ? [] : debut;
    const sure = (titree && dite) || (nom.some((x) => !PETIT.test(x) && !SALUTS.has(x)) && (/(?:^|[\s-])\p{L}\.(?=[\s-]|$)/u.test(ecrit) || prenomConnu(ecrit)));
    const lui = aSonPrenom(nom) || (lettre(nom[0]) && nom[0] === prenom[0]?.[0]);
    const sansPrenom = titree && (!premier.length || premier.length === nom.length);
    return [{ titree, dite, sure, clair: dite && prenomClair(ecrit), petite: nom.slice(premier.length).every((x) => PETIT.test(x)), lui, sansPrenom, mots: nom, nom, premier, liees: lettresLiees(p.ecrit), genres: genresDe(p.ecrit) }];
  });
  // « Camille Roux Architecte » commence par un nom que le titulaire affiche : c'est lui qui signe ainsi.
  const sien = (nom: string[]) => affiches.some((l) => aSonPrenom(l) && l.every((x) => nom.slice(0, l.length).includes(x)));
  const entiers = seules(lues.filter((p) => p.mots.length > 1 && (p.sure || p.dite) && !sien(p.mots)));
  const dites = lues.filter((p) => p.dite);
  // Ses noms de famille : le dernier mot, et ce qui n'est pas un prénom connu, même en tête (« DURAND PAUL », « Rossi Mario »).
  const personnes = dites
    .filter((p) => p.sure || prenomClair(p.nom.at(-1)!))
    .map((p) => ({ p, familles: p.nom.flatMap((x, i) => (SANS_NOM.test(x) || (i < p.nom.length - 1 && PETIT.test(x)) || titre(x) || (i < p.premier.length && p.premier.length > 1) || (prenomConnu(x) && (i < p.premier.length || i < p.nom.length - 1)) ? [] : [i])) }));
  // « M. de la Tour » et « Mme Tour » ; « M. Martin-Dupont » en entier.
  const familles = seules(
    personnes.flatMap(({ p, familles: l }) => [
      { ...p, mots: p.nom.slice(p.premier.length) },
      ...l.flatMap((i) => {
        let j = i;
        while (j > p.premier.length && PETIT.test(p.nom[j - 1])) j--;
        return [i, j].map((k) => ({ ...p, mots: p.nom.slice(k, i + 1) }));
      }),
    ]),
  );
  const courts = seules(personnes.flatMap(({ p, familles: l }) => (p.premier.length ? l.map((i) => ({ ...p, mots: [...p.premier, p.nom[i]] })) : [])));
  const ouvre = (x: string) => SALUTS.has(x) || OUVRE.has(x) || FINIT.test(x) || SE_PRESENTE.test(x);
  const premiers = seules(
    dites
      .filter((p) => !A_TOUS.test(p.premier.join(" ")) && (p.sure || !p.premier.some(ouvre)))
      .map((p) => ({ ...p, mots: p.premier, seul: !p.sure || PRENOMS_OUVRANTS.has(p.premier[0]) })),
  );
  // « m. durand » : son nom entier a son titre, même en minuscules.
  const titrees = seules(dites.filter((p) => p.titree && !sien(p.mots)));
  const courriels = siennes.map((p) => p.courriel).filter((a) => !autres.some((p) => p.courriel === a));
  return (texte) => {
    const lus = motsLus(texte);
    const majuscules = (i: number, n: number) => lus.slice(i, i + n).every((x) => PETIT.test(x.bas) || !minuscule(x));
    /**
     * Le titulaire met-il ici son propre nom, titres compris ? Il signe ou se présente. Son nom de famille connu, une autre personne a
     * son prénom partout ailleurs ; pas encore connu, seulement dans une phrase (« Je vois Camille Roux demain », « M. Roux est là »).
     */
    const deLui = (i: number, f: (typeof lues)[number]): boolean => {
      if (!f.lui && !(f.sansPrenom && inconnu)) return false;
      const debut = debutTitres(lus, i);
      const devant = lus[debut - 1];
      const suite = continue_(lus[i + f.mots.length]);
      if (devant && (FINIT.test(devant.bas) || (SE_PRESENTE.test(devant.bas) && (f.lui || !suite)))) return true;
      if (!f.lui) return false;
      if (!inconnu) return !suite && aSonPrenom(f.mots) && (!devant || /[,\n]/.test(lus[debut].avant));
      if (!devant) return !suite || aSonPrenom(f.mots);
      return !(suite && minuscule(devant) && /^[^\S\n]+$/.test(lus[debut].avant) && !A_VOUS.test(lus[debut - 2]?.bas ?? ""));
    };
    /** Le nom entier, tel qu'il est écrit là : une phrase ordinaire peut avoir les mêmes mots (« Bonjour Nicolas, petit rappel », « J'ai vu Marc »). */
    const ecrite = (i: number, f: (typeof lues)[number]): boolean => {
      const [ici, apres] = [lus.slice(i, i + f.mots.length), lus[i + f.mots.length]];
      const enOrdre = ici.every((x, j) => x.bas === f.mots[j]);
      const separes = ici.some((x, j) => j > 0 && SEPARE.test(x.avant));
      if (deuxNoms(lus, i, f.mots) || (SALUTS.has(ici[0].bas) && (!enOrdre || prenomConnu(ici[1].bas)))) return false;
      if (enOrdre && salue(lus, i) && (separes || (majuscule(ici[0]) && minuscule(ici.at(-1)!)) || (!f.dite && continue_(apres)))) return false;
      if (!enOrdre && !f.dite && !capitales(ici[0])) return false;
      if (deLui(i, f) || (f.lui && ici.at(-1)!.bas === prenom.at(-1))) return false;
      // « Julie Lê », pas « Julie le 12 mars ».
      if (f.petite) return ici.every((x) => (PETIT.test(x.bas) ? /^\P{Ll}(?!\p{Lu})/u.test(x.mot) : !minuscule(x)));
      // « Paul durand », pas « Nicolas : petit rappel » ni « Nicolas petit rappel ».
      const melee = majuscule(ici[0]) && (separes || continue_(apres));
      return (enOrdre && f.clair && !melee) || majuscules(i, f.mots.length);
    };
    /** La phrase continue-t-elle à ce mot ? Pas derrière une virgule, un point ou une ligne, ni s'il salue ou remercie. */
    const colle = (i: number) => i < lus.length && /^[^\S\n]*(?:[:;/(\u2013\u2014-]|$)/.test(lus[i].avant) && !salut(lus, i);
    const suivis = <T extends Forme>(l: T[], ici: (x: Mot, i: number, f: T) => boolean) =>
      lus.some((lu, i) =>
        l.some(
          (f) =>
            f.mots.every((x, j) => lus[i + j]?.bas === x && !(j > 0 && coupe(lus, i + j))) &&
            ici(lu, i, f) && !unAutre(lus, i, f) && !autreNom(lus, i + f.mots.length, f.nom, salue(lus, debutTitres(lus, i))),
        ),
      );
    return (
      entiers.some((f) => cotes(lus, f.mots, (i) => ecrite(i, f) && !unAutre(lus, i, f))) ||
      suivis(courts, (_, i, f) => majuscules(i, f.mots.length) && ecrite(i, f)) ||
      suivis(familles, (x, i, f) => !deLui(i, f) && titreLu(lus, i - 1) && /^\.?[^\S\n]*$/.test(x.avant) && !coupe(lus, i) && !(PETIT.test(f.mots.at(-1)!) && minuscule(lus[i + f.mots.length - 1]))) ||
      suivis(titrees, (x, i, f) => !deLui(i, f) && i > 0 && !!titre(lus[i - 1].bas) && lus[i - 1].mot.length < 5 && !initiale(lus, i - 1) && x.avant[0] === ".") ||
      suivis(premiers, (x, i, f) => majuscule(x) && salue(lus, i) && /^[^\S\n]+$/.test(x.avant) && !(f.seul && colle(i + f.mots.length))) ||
      adressesLues(texte).some((a) => courriels.includes(a))
    );
  };
}

/** Le même, tiré des refus : lié à une adresse ou oublié sans, un nom vaut sa fiche ; seul, il vient d'un reçu. Les autres sont les fiches qui restent. */
export async function nommeurDesRefus(m: Magasin, l: string[]): Promise<(texte: string) => boolean> {
  const sienne = (ecrit: string, courriel: string | null, dite: boolean): Fiche => ({ ecrit, courriel, confirme: 0, source: dite ? "" : "gmail_recus" });
  const siennes = l.flatMap((cle) => {
    const reste = cle.slice(2);
    if (cle.startsWith("p@")) return [sienne("", reste, false)];
    if (cle.startsWith("p#")) return [sienne(reste, null, false)];
    if (cle.startsWith("p*")) return [sienne(reste, null, true)];
    return cle.startsWith("p=") ? [sienne(lienLu(cle).nom, null, true)] : [];
  });
  if (!siennes.length) return () => false;
  const autres: Fiche[] = [];
  for (const p of m.sql<{ id: number; nom_c: string; courriel_c: string | null; confirme: number; source: string }>("SELECT id, nom_c, courriel_c, confirme, source FROM personnes")) {
    if (m.enOubli.has(p.id)) continue;
    // Illisible, une fiche ne dit pas de qui elle est, et n'arrête rien.
    const lue = await Promise.all([m.d(p.nom_c, "personnes:nom"), p.courriel_c && m.d(p.courriel_c, "personnes:courriel")]).catch(() => null);
    if (lue) autres.push({ ecrit: lue[0], courriel: lue[1] && normalCourriel(lue[1]), confirme: p.confirme, source: p.source });
  }
  return nommeur(siennes, autres, await m.nomsDuTitulaire());
}

/** Ce texte nomme-t-il une personne oubliée ? Avec les refus du moment : sans plus rien attendre ensuite. */
export async function nommeUneOubliee(m: Magasin, texte: string): Promise<boolean> {
  for (;;) {
    const avant = m.reglage("refuses_c");
    const nommee = (await nommeurDesRefus(m, await refuses(m)))(texte);
    if (m.reglage("refuses_c") === avant) return nommee;
  }
}

/** Les noms des personnes oubliées. */
const nomsRefuses = (l: string[]) => [...new Set(l.flatMap((cle) => (/^p[#*]/.test(cle) ? [cle.slice(2)] : cle.startsWith("p=") ? [lienLu(cle).nom] : [])))];

/** Le même nom, à l'écriture près, sans titre qui en fasse une autre personne ? */
const memeNom = (nom: string) => {
  const formes = [nom, sansTitre(nom)].map(formeDe);
  return (x: string) => formes.includes(formeDe(x)) && titresVont(x, nom);
};
/** Les refus à lever pour ce nom et l'adresse qu'il a écrite : aucun si on ne sait pas laquelle il désigne, ou si son titre en fait une autre ; null s'il ne désigne aucune personne oubliée. */
function aLever(l: string[], nom: string, courriel: string | null): string[] | null {
  const lui = memeNom(nom);
  const porte = (debut: string, nomDe = (cle: string) => cle.slice(2)) => l.filter((cle) => cle.startsWith(debut) && lui(nomDe(cle)));
  const [seul, sansAdresse, lies] = [porte("p#"), porte("p*"), porte("p=", (cle) => lienLu(cle).nom)];
  const adressesLiees = [...new Set(lies.map((cle) => lienLu(cle).courriel))];
  const deLAdresse = (a: string) => l.filter((cle) => cle === clePersonne("", a) || cle.startsWith(`p=${a} `));
  if (courriel) {
    const refusee = l.includes(clePersonne("", courriel));
    if (!refusee && !sansAdresse.length) return null;
    // Le nom seul reste refusé si une autre personne oubliée le porte encore.
    const autre = adressesLiees.some((a) => a !== courriel) || (refusee && sansAdresse.length > 0);
    return [...(refusee ? deLAdresse(courriel) : sansAdresse), ...(autre ? [] : seul)];
  }
  if (!seul.length && !sansAdresse.length && !lies.length) return nomsRefuses(l).some((x) => !titresVont(x, nom) && formeDe(sansTitre(x)) === formeDe(sansTitre(nom))) ? [] : null;
  return adressesLiees.length + sansAdresse.length > 1 ? [] : [...seul, ...sansAdresse, ...adressesLiees.flatMap(deLAdresse)];
}

/**
 * Ce nom, avec l'adresse si le titulaire l'a écrite, désigne-t-il une personne oubliée ? null si c'est une autre, ou celle d'une
 * fiche qu'il a déjà ; « partiel » s'il n'est qu'un morceau de son nom ; « absent » si son nom n'est pas dans la demande. Sinon
 * l'adresse à poser, qui était déjà la sienne, celle qui ne l'était pas et reste à confirmer, et `lever`, après sa fiche.
 */
export async function reparler(m: Magasin, nom: string, courriel: string | null, demande: readonly string[] = []): Promise<{ courriel: string | null; aConfirmer: string | null; lever: () => Promise<void> } | "partiel" | "absent" | null> {
  const adresse = courriel && demande.some((t) => adressesLues(t).includes(courriel)) ? courriel : null;
  const l = await refuses(m);
  if (!estNom(nom)) return null;
  const mots = motsDuNom(nom);
  const entier = !!aLever(l, nom, adresse);
  if (!entier && (adresse || !nomsRefuses(l).some((x) => titresVont(x, nom) && mots.every((mot) => motsDuNom(x).includes(mot))))) return null;
  for (const p of m.sql<{ nom_c: string; courriel_c: string | null; confirme: number; source: string }>("SELECT nom_c, courriel_c, confirme, source FROM personnes")) {
    const sien = await m.d(p.nom_c, "personnes:nom");
    const lui = titresVont(sien, nom);
    if (adresse) {
      // À une adresse oubliée, une autre personne a pu garder sa fiche.
      const meme = p.courriel_c && normalCourriel(await m.d(p.courriel_c, "personnes:courriel")) === adresse;
      if (meme && (!l.includes(clePersonne("", adresse)) || (lui && formeDe(sien) === formeDe(nom)))) return null;
    } else {
      const siens = nomSeul(sien).split(" ");
      if (!duRecu(p) && lui && mots.every((x) => siens.includes(x))) return null;
    }
  }
  if (!entier) return "partiel";
  if (!estEcrit(nom, demande)) return "absent";
  const sienne = l.some((cle) => cle.startsWith(`p=${adresse} `) && memeNom(nom)(lienLu(cle).nom));
  return {
    courriel: sienne ? adresse : null,
    aConfirmer: sienne ? null : adresse,
    lever: () =>
      changerRefus(m, (avant) => {
        const siens = aLever(enVigueur(avant), nom, adresse) ?? [];
        return avant.filter((cle) => cle.startsWith("p=") || !siens.includes(cle));
      }),
  };
}

/** Cette phrase nomme-t-elle en entier une personne oubliée que le titulaire n'a pas nommée ? Le modèle la tient alors du fil. Un nom d'un seul mot peut être un mot courant. */
export async function nommeeSansLui(m: Magasin, phrase: string, demande?: readonly string[]): Promise<boolean> {
  for (const nom of nomsRefuses(await refuses(m))) if (motsDuNom(nom).length > 1 && estEcrit(nom, [phrase]) && (await reparler(m, sansTitre(nom), null, demande)) === "absent") return true;
  return false;
}

/** La fiche d'une personne dite par le titulaire, donc confirmée : son adresse, s'il y en a une, devient sûre (adressesConfirmees). */
export async function ecrirePersonne(m: Magasin, p: { nom: string; courriel: string | null; lien: string | null; tutoiement: boolean }): Promise<void> {
  m.sql(
    "INSERT INTO personnes (nom_c, courriel_c, lien_c, lien_dit, tutoiement, source, confirme, cree_le) VALUES (?, ?, ?, ?, ?, 'accueil', 1, ?)",
    await m.c(p.nom, "personnes:nom"),
    p.courriel ? await m.c(p.courriel, "personnes:courriel") : null,
    p.lien ? await m.c(p.lien, "personnes:lien") : null,
    p.lien ? 1 : 0,
    p.tutoiement ? 1 : 0,
    Date.now(),
  );
}
