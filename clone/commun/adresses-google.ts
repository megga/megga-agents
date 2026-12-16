// Les adresses des fichiers Google (bloc G du plan 29, docs/clone-agent/29-plan-80-workflows.md ; choix de Julien du
// 16.12.2026) : le titulaire donne l'adresse d'un classeur ou d'un document, jamais son identifiant nu, que le détecteur des
// secrets prend pour un jeton (44 signes, lettres et chiffres). Trois formes fermées, écrites une fois ici : l'adresse d'un
// classeur, celle d'un document, et le nom d'un onglet. commun/identifiants.ts les nomme pour les correspondances (FORMES_NOMMEES),
// commun/ecritures.ts pour les champs fermés qui reçoivent l'identifiant extrait (FORMES).
//
// Une adresse : « https:// » seulement, l'hôte exact en minuscules, une liste fermée de chemins, de paramètres et de fragments.
// Rien d'autre : ni « http:// », ni une adresse sans protocole, ni « drive.google.com/open?id= », ni une adresse publiée
// (« /d/e/ »), ni « resourcekey », ni un port, un « @ », un « % », un « .. », une majuscule dans l'hôte, un blanc, un retour à
// la ligne ou un signe hors de l'ASCII. L'identifiant : 25 à 64 lettres ASCII, chiffres, « _ » ou « - ».

import { trouveCle } from "../passerelle/src/classes";

/** L'identifiant d'un fichier dans son adresse. */
const ID = "([A-Za-z0-9_-]{25,64})";
/** Le compte Google choisi dans l'adresse (« /u/0 »). */
const COMPTE = "(?:/u/(?:[0-9]|[1-9][0-9]))?";
/** Un paramètre de la liste fermée. */
const PARAMETRE = "(?:usp=[a-z_]{1,40}|gid=[0-9]{1,12}|tab=t\\.[A-Za-z0-9_-]{1,40}|ouid=[0-9]{1,30}|rtpof=true|sd=true|pli=1|authuser=[0-9]{1,2})";
/** La requête : huit paramètres au plus, chacun de la liste. */
const REQUETE = `(?:\\?${PARAMETRE}(?:&${PARAMETRE}){0,7})?`;
/** Une adresse de 400 signes au plus, d'un seul tenant. */
const BORNE = "(?=[!-~]{1,400}$)";

/** L'adresse d'un classeur Google : « https://docs.google.com/spreadsheets[/u/<n>]/d/<identifiant>[/edit|…][?…][#gid=<n>] ». */
export const CLASSEUR_GOOGLE = new RegExp(`^${BORNE}https://docs\\.google\\.com/spreadsheets${COMPTE}/d/${ID}(?:/(?:edit|view|preview|htmlview))?${REQUETE}(?:#gid=[0-9]{1,12})?$`);
/** L'adresse d'un document Google : « https://docs.google.com/document[/u/<n>]/d/<identifiant>[/edit|…][?…][#heading=h.<…>] ». */
export const DOCUMENT_GOOGLE = new RegExp(`^${BORNE}https://docs\\.google\\.com/document${COMPTE}/d/${ID}(?:/(?:edit|view|preview))?${REQUETE}(?:#heading=h\\.[a-z0-9]{1,40})?$`);
/**
 * Le nom d'un onglet de classeur : 1 à 100 lettres, chiffres, espaces, « _ », « - », « . », « & », « / », « + »
 * ou parenthèses (« & », « / » et « + » ajoutés par Julien le 16.12.2026), une lettre ou un chiffre au début, une lettre,
 * un chiffre ou « ) » à la fin. Jamais une apostrophe (droite ou courbe), un « ! », un « : », ni un invisible (la garde de TABLE_AIRTABLE, commun/identifiants.ts) : posé entre apostrophes (plageDeLOnglet), il ne
 * sort jamais de son nom pour devenir une plage ou un autre onglet.
 */
export const ONGLET_GOOGLE = /^(?![^]*[\p{Default_Ignorable_Code_Point}\p{Cf}⠀])(?=.{1,100}$)[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} _().&/+-]*[\p{L}\p{M}\p{N})])?$/u;

/** Les formes d'adresse dont l'identifiant s'extrait, par leur nom (commun/ecritures.ts, FORMES ; identifiants.ts). */
export const ADRESSES_GOOGLE = Object.freeze({ classeur_google: CLASSEUR_GOOGLE, document_google: DOCUMENT_GOOGLE });
export type FormeAdresseGoogle = keyof typeof ADRESSES_GOOGLE;
export const formeAdresseGoogle = (nom: unknown): nom is FormeAdresseGoogle => typeof nom === "string" && Object.hasOwn(ADRESSES_GOOGLE, nom);

/**
 * L'identifiant d'une adresse à sa forme, ou undefined. Jamais un identifiant qui a la forme d'une clé à préfixe (« AIza… »,
 * « ghp_… », trouveCle de la passerelle) : une clé collée dans une adresse ne part pas comme un identifiant de fichier.
 */
export function identifiantGoogle(forme: FormeAdresseGoogle, v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const id = ADRESSES_GOOGLE[forme].exec(v)?.[1];
  return id === undefined || trouveCle(id) ? undefined : id;
}

/** Les lignes lues d'un onglet (rapport-table, echeances-table : les cent premières). */
export const LIGNES_ONGLET = 100;
/** La plage d'un onglet de forme ONGLET_GOOGLE : son nom toujours entre apostrophes, puis ses cent premières lignes. */
export const plageDeLOnglet = (nom: string): string => `'${nom}'!1:${LIGNES_ONGLET}`;
