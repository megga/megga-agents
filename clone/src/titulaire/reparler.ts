// Une personne oubliée dont le titulaire reparle (choix de Julien du 23.12.2026) : elle revient, confirmée, et ses refus se
// lèvent, les siens seulement. Seuls comptent les mots de sa demande, jamais ce que le modèle tient du fil. Et ce qui, dans un
// texte, nomme une personne qu'il oublie (nommeur).

import { enForme } from "../../commun/formes-unicode";
import { PRENOMS_ET_MOTS } from "../../commun/prenoms";
import { changerRefus, clePersonne, enVigueur, estNom, formeDe, lienLu, nomRange, nomSeul, normalCourriel, prenomClair, prenomConnu, refuses, sansTitre, titre, titresColles, titresVont } from "./extraction";
import type { Magasin } from "./magasin";

const motsDuNom = (nom: string) => nomSeul(sansTitre(nom)).split(" ");

/** Un mot d'un texte, sans accents, et ce qui le sépare du précédent. */
type Mot = { mot: string; bas: string; avant: string };
/** Les mots d'un texte ; ceux d'une adresse ne comptent pas. « À », seul, n'est pas l'initiale « A. ». */
function motsLus(t: string): Mot[] {
  const nu = enForme(t, "NFD").replace(/(?<![\p{L}\p{N}])A\u0300(?![\p{L}\p{N}\p{M}])/gu, "a").replace(/\p{M}/gu, "");
  const texte = titresColles(nu).replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/gu, " ");
  return [...texte.matchAll(/([^\p{L}\p{N}]*)([\p{L}\p{N}]+)/gu)].map(([, avant, mot]) => ({ mot, bas: mot.toLowerCase(), avant }));
}
const majuscule = (x: Mot) => /^\p{Lu}/u.test(x.mot);
/** Un titre abrégé d'une ou deux lettres veut sa majuscule, et pas d'apostrophe derrière : ni « m'honore », ni « me ». */
const titreLu = (lus: Mot[], i: number) => i >= 0 && !!titre(lus[i].bas) && (lus[i].bas.length > 2 || (majuscule(lus[i]) && !/^['’]/.test(lus[i + 1]?.avant ?? "")));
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

/** Un nom écrit dans un des messages de la demande. */
const estEcrit = (nom: string, demande: readonly string[] = []): boolean => demande.some((t) => cotes(motsLus(t), motsDuNom(nom)));
/** Un lien, mot à mot : rien ne s'y lit comme un titre ou une société. */
export const lienEcrit = (lien: string, demande: readonly string[] = []): boolean => demande.some((t) => cotes(motsLus(t), motsLus(lien).map((x) => x.bas)));

/** Une adresse, apostrophe comprise (« o'brien@… ») ; derrière une élision (« d'anne@… »), les deux lectures. */
const ADRESSE = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const ELISION = /^(?:'|(?:[cdjlmnst]|(?:jus|lors|puis|quoi)?qu|un|(?:[dn]e|a|da|su)ll)')/;
const adressesLues = (t: string) => [...normalCourriel(t).replaceAll("’", "'").matchAll(ADRESSE)].flatMap(([a]) => [a, a.replace(ELISION, "")]);

type Fiche = { ecrit: string; courriel: string | null; confirme: number; source: string };
/** Tirée d'un reçu et pas confirmée, une fiche ne compte pas pour son nom : n'importe qui signe ainsi. */
export const duRecu = (p: Pick<Fiche, "confirme" | "source">) => !p.confirme && p.source === "gmail_recus";

/** Une initiale ou un article ne nomme personne : « P. Durand » n'est pas dans « P.S. », ni « M. Le Goff » dans « Le devis ». */
const SANS_NOM = /^(?:.|et|und|and|le|la|les|de|du|des|the|el|los|las|al|der|die|das|den|von)$/u;
/** Les petits mots d'un nom, écrits sans majuscule (« Banque de Genève », « Bank of Ireland »). */
const PETIT = new RegExp(`${SANS_NOM.source}|^(?:of|au|aux|en|di|da|del|della|do|dos|van|zu|pour|for)$`, "u");
/** Ce qui salue ou remercie : le mot d'après est une personne. */
const SALUTS = new Set("salut bonjour bonsoir coucou cher chere chers cheres merci hello hi hey dear thanks hallo liebe lieber danke ciao caro cara grazie buongiorno hola querido querida estimado estimada gracias ola obrigado obrigada".split(" "));

/** Un titre qui dit un homme ou une femme ; « Dr » ou « Me » ne contredit ni l'un ni l'autre. */
const GENRES = new Map([["m", "m"], ["mme", "f"], ["mlle", "f"]]);
const genres = (mots: string[]) => mots.flatMap((x) => GENRES.get(titre(x) ?? "") ?? []);
/** Entre deux titres : « M. et Mme Roux ». */
const LIAISON = /^(?:et|und|and|e|y)$/;
const genresDe = (nom: string) => {
  const mots = motsLus(nom).map((x) => x.bas);
  return genres(mots.slice(0, mots.findIndex((x) => !titre(x) && !LIAISON.test(x))));
};
/** Ceux des titres écrits juste devant ce mot, même en minuscules avec leur point (« m. roux »). */
function genresDevant(lus: Mot[], i: number): string[] {
  let j = i;
  while (j > 0 && /^\.?[^\S\n]*$/.test(lus[j].avant) && !coupe(lus, j) && (titreLu(lus, j - 1) || LIAISON.test(lus[j - 1].bas) || (!!titre(lus[j - 1].bas) && lus[j].avant[0] === "."))) j--;
  return genres(lus.slice(j, i).map((x) => x.bas));
}
/** Un trait d'union devant ce mot : « Pierre », dans « Jean-Pierre ». */
const lie = (x?: Mot) => /^[-\u2010\u2011]$/.test(x?.avant ?? "");

const lettre = (x: string) => /^\p{L}$/u.test(x);
const elidee = (lus: Mot[], i: number) => /^['’]/.test(lus[i + 1]?.avant ?? "");
/** Les lettres seules d'un nom qui n'en sont pas des initiales : « Jeanne d'Arc », « José Ortega y Gasset ». */
function lettresLiees(nom: string): string[] {
  const lus = motsLus(nom);
  return lus.filter((x, i) => lettre(x.bas) && (elidee(lus, i) || (/^[eiy]$/.test(x.bas) && i > 0 && /^\s/.test(lus[i + 1]?.avant ?? "")))).map((x) => x.bas);
}

/** Des mots qui nomment une personne, son prénom ou ce qui le remplace, ses lettres qui ne sont pas des initiales, et ce que disent ses titres. */
type Forme = { mots: string[]; premier: string[]; liees: string[]; genres: string[] };
/**
 * Écrits ici, nomment-ils quelqu'un d'autre, ou personne ? « M. Roux » pour Mme Roux, « Jean-Pierre » ou « Saint-Jean » pour Jean ; une
 * initiale est une majuscule sans apostrophe derrière (« Marc A. », pas « Marc a répondu »).
 */
function unAutre(lus: Mot[], i: number, { mots, premier, liees, genres: siens }: Forme): boolean {
  const fin = i + mots.length;
  const initiales = lus.slice(i, fin).filter((x, j) => lettre(x.bas) && !/^\p{Ll}/u.test(x.mot) && !elidee(lus, i + j)).length;
  if (initiales < mots.filter((x) => lettre(x) && !liees.includes(x)).length) return true;
  if ((i > 0 && lie(lus[i]) && premier.includes(lus[i].bas)) || (lie(lus[fin]) && premier.includes(lus[fin - 1].bas))) return true;
  const ecrits = siens.length ? genresDevant(lus, i) : [];
  return ecrits.length > 0 && !ecrits.some((x) => siens.includes(x));
}

/**
 * Ce qui nomme une de `siennes` dans un texte : son nom entier ; son adresse ; avec une majuscule, son premier mot derrière un salut. Si
 * le nom est sûrement celui d'une personne (un titre, une initiale, un prénom connu), aussi un titre et son nom de famille, et son
 * prénom avec une majuscule. Sinon, dans le doute, un texte effacé ne se récupère pas : un nom d'un seul mot compte avec une majuscule,
 * sauf en tête de phrase, comme un prénom qui est aussi un mot (« Pierre »). Le nom entier veut ses majuscules (« Service Client »),
 * sauf avec un prénom qui n'est rien d'autre (« paul durand »). Jamais ce qui nomme quelqu'un d'autre (unAutre), ce qu'une des `autres`
 * porte aussi, ni le prénom du `titulaire`, dont il signe. D'un reçu, le nom entier, toujours avec ses majuscules, s'il est sûrement
 * celui d'une personne, ou l'adresse : n'importe qui signe comme il veut.
 */
export function nommeur(siennes: readonly Fiche[], autres: readonly Fiche[], titulaire: string): (texte: string) => boolean {
  const restent = [titulaire, ...autres.filter((p) => !duRecu(p)).map((p) => p.ecrit)].map(motsDuNom);
  const seules = <T extends Forme>(l: T[]) => l.filter(({ mots }) => !SANS_NOM.test(mots.join(" ")) && !restent.some((siens) => mots.every((x) => siens.includes(x))));
  const lues = siennes.map((p) => {
    const [range, nom] = [nomRange(p.ecrit), sansTitre(p.ecrit)];
    const titree = range !== nom;
    const initiale = /(?:^|[\s-])\p{L}\.(?=[\s-]|$)/u.test(nom);
    const dite = !duRecu(p);
    return { titree, sure: titree || initiale || prenomConnu(nom), clair: dite && prenomClair(nom), dite, premier: motsDuNom(nom.split(" ")[0]), mots: motsDuNom(nom), liees: lettresLiees(p.ecrit), genres: genresDe(p.ecrit) };
  });
  const entiers = seules(lues.filter((p) => p.mots.length > 1 && (p.sure || p.dite)));
  const dites = lues.filter((p) => p.dite);
  const sures = dites.filter((p) => p.sure);
  const premiers = seules(dites.map((p) => ({ ...p, mots: p.premier })));
  const [aussiMots, clairs] = [true, false].map((mot) => sures.filter((p) => PRENOMS_ET_MOTS.has(p.premier.join(" ")) === mot).map((p) => ({ ...p, mots: p.premier })));
  const prenoms = seules(clairs);
  // « M. de la Tour », « Mme Blanc » pour « Marie Claire Blanc » : la fin de son nom, de plus en plus courte.
  const familles = seules(sures.flatMap((p) => p.mots.map((_, i) => ({ ...p, mots: p.mots.slice(i) }))));
  const dansLaPhrase = seules([...aussiMots, ...dites.filter((p) => p.mots.length === 1)]);
  // « M. Durand » : son nom entier a son titre, même en minuscules (« m. durand »).
  const titrees = seules(dites.filter((p) => p.titree));
  const courriels = siennes.map((p) => p.courriel).filter((a) => !autres.some((p) => p.courriel === a));
  return (texte) => {
    const lus = motsLus(texte);
    const suivis = (l: Forme[], ici: (x: Mot, i: number) => boolean) =>
      lus.some((lu, i) => ici(lu, i) && l.some((f) => f.mots.every((x, j) => lus[i + j]?.bas === x && !(j > 0 && coupe(lus, i + j))) && !unAutre(lus, i, f)));
    const majuscules = (i: number, n: number) => lus.slice(i, i + n).every((x) => PETIT.test(x.bas) || !/^\p{Ll}/u.test(x.mot));
    return (
      entiers.some((f) => cotes(lus, f.mots, (i) => (f.clair || majuscules(i, f.mots.length)) && !unAutre(lus, i, f))) ||
      suivis(familles, (_, i) => titreLu(lus, i - 1) && !coupe(lus, i)) ||
      suivis(titrees, (x, i) => i > 0 && !!titre(lus[i - 1].bas) && x.avant[0] === ".") ||
      suivis(prenoms, majuscule) ||
      suivis(premiers, (x, i) => majuscule(x) && i > 0 && SALUTS.has(lus[i - 1].bas) && /^[^\S\n]+$/.test(x.avant)) ||
      suivis(dansLaPhrase, (x, i) => majuscule(x) && i > 0 && !coupe(lus, i) && !x.avant.includes("\n")) ||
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
  for (const p of m.sql<{ id: number; nom_c: string; courriel_c: string | null; confirme: number; source: string }>("SELECT id, nom_c, courriel_c, confirme, source FROM personnes"))
    if (!m.enOubli.has(p.id)) autres.push({ ecrit: await m.d(p.nom_c, "personnes:nom"), courriel: p.courriel_c && normalCourriel(await m.d(p.courriel_c, "personnes:courriel")), confirme: p.confirme, source: p.source });
  return nommeur(siennes, autres, await m.prenom());
}

/** Les noms des personnes oubliées. */
const nomsRefuses = (l: string[]) => [...new Set(l.flatMap((cle) => (/^p[#*]/.test(cle) ? [cle.slice(2)] : cle.startsWith("p=") ? [lienLu(cle).nom] : [])))];

/** Les refus à lever pour ce nom et l'adresse qu'il a écrite : aucun si on ne sait pas laquelle il désigne, ou si son titre en fait une autre ; null s'il ne désigne aucune personne oubliée. */
function aLever(l: string[], nom: string, courriel: string | null): string[] | null {
  const formes = [nom, sansTitre(nom)].map(formeDe);
  const porte = (debut: string, nomDe = (cle: string) => cle.slice(2)) => l.filter((cle) => cle.startsWith(debut) && formes.includes(formeDe(nomDe(cle))) && titresVont(nomDe(cle), nom));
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
 * l'adresse à poser, et `lever`, après sa fiche.
 */
export async function reparler(m: Magasin, nom: string, courriel: string | null, demande: readonly string[] = []): Promise<{ courriel: string | null; lever: () => Promise<void> } | "partiel" | "absent" | null> {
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
  return {
    courriel: adresse,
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
