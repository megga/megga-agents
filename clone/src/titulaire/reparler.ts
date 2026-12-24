// Une personne oubliée dont le titulaire reparle (choix de Julien du 23.12.2026) : elle revient, confirmée, et ses refus se
// lèvent, les siens seulement. Seuls comptent les mots de sa demande, jamais ce que le modèle tient du fil. Et ce qui, dans un
// texte, nomme une personne qu'il oublie (nommeur).

import { enForme } from "../../commun/formes-unicode";
import { changerRefus, clePersonne, estNom, formeDe, nomSeul, normalCourriel, refuses, sansAccents, sansTitre, TITRE } from "./extraction";
import type { Magasin } from "./magasin";
import { adresses } from "./moteur";

const motsDuNom = (nom: string) => nomSeul(sansTitre(nom)).split(" ");

/** Les mots d'un texte, sans accents ; ceux d'une adresse ne comptent pas. */
const motsLus = (t: string) => sansAccents(t).replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/gu, " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Un nom, ou un lien, écrit dans la demande : ses mots côte à côte, dans un ordre ou l'autre. */
export function estEcrit(nom: string, demande: readonly string[] = []): boolean {
  const mots = motsDuNom(nom);
  const lus = motsLus(demande.join("\n").toLowerCase());
  const forme = mots.sort().join(" ");
  return lus.some((_, i) => lus.slice(i, i + mots.length).sort().join(" ") === forme);
}

type Fiche = { ecrit: string; courriel: string | null; confirme: number; source: string };
/** Tirée d'un reçu et pas confirmée, une fiche ne compte pas pour son nom : n'importe qui signe ainsi. */
export const duRecu = (p: Pick<Fiche, "confirme" | "source">) => !p.confirme && p.source === "gmail_recus";

/** Son prénom, puis tous ses mots, le prénom d'abord : « Jean-Marc Roux », « Durand, Paul », « DURAND Paul ». */
function prenomEtNom(nom: string): [string[], string[]] {
  const n = sansAccents(nom).slice(-sansTitre(nom).length);
  const [, famille = "", prenom = n.split(" ")[0]] = n.match(/^([^,]+), ?(.+)$/) ?? n.match(/^((?:[\p{Lu}'’-]{2,} )+)(.*\p{Ll}.*)$/u) ?? [];
  return [motsDuNom(prenom), motsDuNom(famille ? `${prenom} ${famille}` : n)];
}
/** Une initiale, un article ou le mot d'un service ne nomme personne : « P. Durand » n'est pas dans « P.S. », « M. Le Goff » dans « Le devis », ni « Service Client » dans « Service compris ». */
const SANS_NOM = /^(?:.|le|la|les|de|du|des|the|el|los|las|al|der|die|das|den|von|service|support|equipe|team|cabinet|agence|banque|societe|groupe|hotel|restaurant|garage|direction|secretariat|customer)$/u;

/**
 * Ce qui nomme une de `siennes` dans un texte : son nom entier ; un titre et son nom de famille ; avec une majuscule, son prénom
 * ou son seul nom ; son adresse. Pas ce qu'une des `autres` porte aussi, ni le prénom du `titulaire`, dont il signe. D'un reçu, le
 * nom entier ou l'adresse seulement.
 */
export function nommeur(siennes: readonly Fiche[], autres: readonly Fiche[], titulaire: string): (texte: string) => boolean {
  const restent = [titulaire, ...autres.filter((p) => !duRecu(p)).map((p) => p.ecrit)].map(motsDuNom);
  const seules = (l: string[][]) => l.filter((mots) => !SANS_NOM.test(mots.join(" ")) && !restent.some((siens) => mots.every((x) => siens.includes(x))));
  const entiers = seules(siennes.map((p) => motsDuNom(p.ecrit))).filter((mots) => mots.length > 1);
  const dites = siennes.filter((p) => !duRecu(p)).map((p) => prenomEtNom(p.ecrit));
  const prenoms = seules(dites.map(([prenom]) => prenom));
  // « M. de la Tour », « Mme Blanc » pour « Marie Claire Blanc » : la fin de son nom, de plus en plus courte.
  const familles = seules(dites.flatMap(([, mots]) => mots.map((_, i) => mots.slice(i))));
  const courriels = siennes.map((p) => p.courriel).filter((a) => !autres.some((p) => p.courriel === a));
  return (texte) => {
    const lus = motsLus(texte);
    const suivis = (l: string[][], ici: (i: number) => boolean) => lus.some((_, i) => ici(i) && l.some((mots) => mots.every((x, j) => lus[i + j]?.toLowerCase() === x)));
    return (
      entiers.some((mots) => estEcrit(mots.join(" "), [texte])) ||
      suivis(familles, (i) => TITRE.test(lus[i - 1]?.toLowerCase() ?? "")) ||
      suivis(prenoms, (i) => /^\p{Lu}/u.test(lus[i])) ||
      adresses(enForme(texte, "NFC")).some((a) => courriels.includes(a))
    );
  };
}

/** Les noms des personnes oubliées. */
const nomsRefuses = (l: string[]) => [...new Set(l.flatMap((cle) => (/^p[#*]/.test(cle) ? [cle.slice(2)] : cle.startsWith("p=") ? [cle.slice(cle.indexOf(" ") + 1)] : [])))];

/** Les refus à lever pour ce nom et l'adresse qu'il a écrite : aucun si on ne sait pas laquelle il désigne ; null s'il ne désigne aucune personne oubliée. */
function aLever(l: string[], nom: string, courriel: string | null): string[] | null {
  const formes = [nom, sansTitre(nom)].map(formeDe);
  const porte = (debut: string, nomDe = (cle: string) => cle.slice(2)) => l.filter((cle) => cle.startsWith(debut) && formes.includes(formeDe(nomDe(cle))));
  const [seul, sansAdresse, lies] = [porte("p#"), porte("p*"), porte("p=", (cle) => cle.slice(cle.indexOf(" ")))];
  const adressesLiees = [...new Set(lies.map((cle) => cle.slice(2, cle.indexOf(" "))))];
  const deLAdresse = (a: string) => l.filter((cle) => cle === clePersonne("", a) || cle.startsWith(`p=${a} `));
  if (courriel) {
    const refusee = l.includes(clePersonne("", courriel));
    if (!refusee && !sansAdresse.length) return null;
    // Le nom seul reste refusé si une autre personne oubliée le porte encore.
    const autre = adressesLiees.some((a) => a !== courriel) || (refusee && sansAdresse.length > 0);
    return [...(refusee ? deLAdresse(courriel) : sansAdresse), ...(autre ? [] : seul)];
  }
  if (!seul.length && !sansAdresse.length && !lies.length) return null;
  return adressesLiees.length + sansAdresse.length > 1 ? [] : [...seul, ...sansAdresse, ...adressesLiees.flatMap(deLAdresse)];
}

/**
 * Ce nom, avec l'adresse si le titulaire l'a écrite, désigne-t-il une personne oubliée ? null si c'est une autre, ou celle d'une
 * fiche qu'il a déjà ; « partiel » s'il n'est qu'un morceau de son nom ; « absent » si son nom n'est pas dans la demande. Sinon
 * l'adresse à poser, et `lever`, après sa fiche.
 */
export async function reparler(m: Magasin, nom: string, courriel: string | null, demande: readonly string[] = []): Promise<{ courriel: string | null; lever: () => Promise<void> } | "partiel" | "absent" | null> {
  const adresse = courriel && demande.some((t) => adresses(enForme(t, "NFC")).includes(courriel)) ? courriel : null;
  const l = await refuses(m);
  if (!estNom(nom)) return null;
  const mots = motsDuNom(nom);
  const entier = !!aLever(l, nom, adresse);
  if (!entier && (adresse || !nomsRefuses(l).some((x) => mots.every((mot) => motsDuNom(x).includes(mot))))) return null;
  for (const p of m.sql<{ nom_c: string; courriel_c: string | null; confirme: number; source: string }>("SELECT nom_c, courriel_c, confirme, source FROM personnes")) {
    const sien = await m.d(p.nom_c, "personnes:nom");
    if (adresse) {
      // À une adresse oubliée, une autre personne a pu garder sa fiche.
      const meme = p.courriel_c && normalCourriel(await m.d(p.courriel_c, "personnes:courriel")) === adresse;
      if (meme && (!l.includes(clePersonne("", adresse)) || formeDe(sien) === formeDe(nom))) return null;
    } else {
      const siens = nomSeul(sien).split(" ");
      if (!duRecu(p) && mots.every((x) => siens.includes(x))) return null;
    }
  }
  if (!entier) return "partiel";
  if (!estEcrit(nom, demande)) return "absent";
  return {
    courriel: adresse,
    lever: () =>
      changerRefus(m, (avant) => {
        const siens = aLever(avant, nom, adresse) ?? [];
        return avant.filter((cle) => !siens.includes(cle));
      }),
  };
}

/** Cette phrase nomme-t-elle en entier une personne oubliée que le titulaire n'a pas nommée ? Le modèle la tient alors du fil. Un nom d'un seul mot peut être un mot courant. */
export async function nommeeSansLui(m: Magasin, phrase: string, demande?: readonly string[]): Promise<boolean> {
  for (const nom of nomsRefuses(await refuses(m))) if (motsDuNom(nom).length > 1 && estEcrit(nom, [phrase]) && (await reparler(m, nom, null, demande)) === "absent") return true;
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
