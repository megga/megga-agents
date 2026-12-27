// Le secret (sous-lot 26.1 du plan 26) : le nom du fournisseur de connexions aux applications, et celui des intégrations des
// applications à clé, n'atteignent jamais le titulaire ni le modèle. Le code garde ces noms dans ses identifiants internes.
//
// Le masque ne joue qu'à la sortie, vers le modèle ou l'écran, et seulement sur ce qui vient du fournisseur et des
// intégrations (leurs descriptions, leurs noms d'applications, leurs erreurs) ou des erreurs du relais et de l'instance :
// jamais sur une donnée du titulaire rendue par un outil, jamais avant une décision du sas (genre, plancher, preuve,
// empreinte), qui se prend toujours sur le texte brut.

import { enForme } from "./formes-unicode.ts";

/** Une lettre du nom, puis au plus une espace : le texte gardé avant ce lot a changé un invisible en espace (« com posio »). */
const lettres = (mot: string) => mot.split("").join("\\s?");

/**
 * Le nom seul, avec son domaine éventuel : rien de ce qui l'entoure. Des littéraux et des « \s? » sans quantificateur
 * imbriqué : un temps linéaire, quelle que soit l'entrée.
 */
const NOM = `(?:${lettres("composio")}|${lettres("activepieces")})(?:\\.(?:dev|com|io))?`;
const NOM_G = new RegExp(NOM, "gi");
const NOM_1 = new RegExp(NOM, "i");

/** Les invisibles (trait d'union conditionnel, espaces de largeur nulle, sélecteurs de variante, étiquettes…). */
const INVISIBLES = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** Le texte ramené à ses formes simples (NFKC : « ｃｏｍｐｏｓｉｏ » devient « composio »), sans invisible, jamais remplacé par une espace. */
const simple = (t: string) => enForme(t, "NFKC").replace(INVISIBLES, "");

/** Ce qu'un texte coupé garde en plus de sa longueur finale : le nom entier à la coupure se voit encore, et se masque. */
export const MARGE = 64;

/** Le texte nomme-t-il le fournisseur ou les intégrations ? */
export const nommeFournisseur = (t: string): boolean => NOM_1.test(simple(t));

/**
 * Le texte sans ces noms, pour la sortie : chacun devient « app », les mots voisins restent. Coupé à `max` (avant le
 * masque, avec une marge, puis après) : le coût suit la longueur gardée, jamais celle reçue.
 */
export function sansFournisseur(t: string, max?: number): string {
  if (max === undefined) return simple(t).replace(NOM_G, "app");
  // Les invisibles retirés avant la coupure à la marge (une borne large d'abord) : placés devant le nom, ils ne le coupent pas.
  return simple(t.slice(0, 4 * (max + MARGE)))
    .slice(0, max + MARGE)
    .replace(NOM_G, "app")
    .slice(0, max);
}
