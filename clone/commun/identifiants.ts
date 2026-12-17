// Les formes des identifiants tapés (lot S2b du plan 29, docs/clone-agent/29-plan-80-workflows.md) : chaque fichier
// d'application (atelier/gabarits/catalogue/_applications/<application>.json, « identifiants ») déclare les formes que ses
// correspondances nomment, et ce module les résout. Une déclaration est un genre paramétré (« uuid », « signes ») ou une forme
// nommée du code (« nommee »), d'une liste fermée. Le fichier ne porte jamais une expression régulière : ce module bâtit celle
// d'un genre, toujours ancrée, bornée par des quantificateurs explicites, ses littéraux échappés, sans drapeau.
//
// commun/tables-applications.ts lit la structure de chaque déclaration (clés exactes, types, bornes) ; ici, une classe, un
// signe ou une forme nommée hors de sa liste, une longueur à l'envers, une valeur refusée hors de l'alphabet ou de la longueur,
// un nom de forme déjà pris par une clé de correspondance, et un même nom déclaré autrement dans deux fichiers lèvent
// ApplicationsInvalides, avec le fichier, la section et le nom : aucune réparation, aucun repli. commun/gestes.ts en tire
// FORMES_FERMEES, dans l'ordre des fichiers (FICHIERS_APPLICATIONS) puis de leurs clés.
//
// Les formes livrées sont celles que W6 à W12 écrivaient en code (choix de Julien des 11 et 12.12.2026), à la valeur près :
// test/identifiants-s2b.test.ts le fige sur un jeu fixe de sondes.

import { CLASSEUR_GOOGLE, DOCUMENT_GOOGLE, ONGLET_GOOGLE } from "./adresses-google";
import { DESTINATAIRE_PANDADOC, DOCUMENT_PANDADOC, NOM_EXPEDITEUR_MAILERLITE, ROLE_PANDADOC } from "./ecritures";
import { batirForme } from "./formes";
import { APPLICATIONS, ApplicationsInvalides, lieu, type DeclarationIdentifiant, type FichierApplication } from "./tables-applications";

// Les classes et les signes des genres, définis avec le constructeur des expressions (commun/formes.ts).
export { CLASSES, SIGNES } from "./formes";

/** Les clés qu'une correspondance porte toujours (commun/gestes.ts, lireGeste). */
export const CLES_REQUISES = Object.freeze(["outil", "champs"]);
/** Les autres clés d'une correspondance, hors des formes : un nom de forme n'en reprend aucune. */
export const CLES_FACULTATIVES = Object.freeze(["version", "libres", "constantes", "entiers", "prefixes", "identite", "filtres", "coupe", "cellules", "dates", "grille"]);
const CLES_PRISES: readonly string[] = [...CLES_REQUISES, ...CLES_FACULTATIVES];

/** Un domaine : des étiquettes de lettres minuscules, de chiffres et de « - » (jamais au bord), la dernière commençant par une lettre. */
const DOMAINE = String.raw`(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,20}[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?`;
/** Un segment de chemin : jamais vide, jamais « . » ni « .. ». */
const SEGMENT_CHEMIN = String.raw`(?!\.{1,2}(?:/|$))[A-Za-z0-9._~-]+`;
/**
 * Une propriété Search Console (W7, choix de Julien du 11.12.2026) : « https://<domaine>/ » (ou « http:// ») suivi d'un chemin
 * facultatif, ou « sc-domain:<domaine> » ; le domaine en minuscules, sans espace, ni port, ni « ? », ni « # » ; le chemin fait
 * de segments de lettres, de chiffres, de « . », « _ », « ~ » ou « - », jamais « . » ni « .. » seuls, ni « % » (un point
 * encodé), ni deux barres de suite : il ne remonte jamais au-dessus de la propriété tapée. Elle compte comme un lien donné par
 * le titulaire (formeDeLien).
 */
export const PROPRIETE_SEARCH_CONSOLE = new RegExp(`^(?=.{1,300}$)(?:https?://${DOMAINE}/(?:${SEGMENT_CHEMIN}/)*(?:${SEGMENT_CHEMIN})?|sc-domain:${DOMAINE})$`);
/**
 * Une table Airtable (W12, choix de Julien du 12.12.2026) : « tbl » suivi de 14 lettres ou chiffres, ou son nom : 1 à 100
 * lettres, chiffres, espaces, « _ », « - », apostrophes ou parenthèses, une lettre ou un chiffre au début et une lettre, un
 * chiffre ou « ) » à la fin. Ni « . », ni « / », ni « ? », ni « # », ni « % » : le nom part dans le chemin de l'adresse de
 * l'appel, et n'y ajoute rien. Aucun invisible (commun/gestes.ts, INVISIBLES_AIRTABLE) ; un accent combinant reste permis.
 */
export const TABLE_AIRTABLE = /^(?:tbl[A-Za-z0-9]{14}|(?![^]*[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800])(?=.{1,100}$)[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} _'’()-]*[\p{L}\p{M}\p{N})])?)$/u;
/**
 * Un établissement Google Business Profile (W19, choix de Julien du 16.12.2026) : « accounts/<numéro>/locations/<numéro> »,
 * en ASCII, chaque numéro de 1 à 25 chiffres, sans zéro en tête. Ni espace, ni barre de plus, ni lettre, ni « ? », ni « # »,
 * ni « % », ni autre préfixe : la valeur part telle quelle dans le nom de la ressource lue (`location_name`), et n'y ajoute
 * rien. Un préfixe de MEGGA (commun/gestes.ts, PREFIXE) ne porte qu'un numéro : celui-ci en a deux.
 */
export const ETABLISSEMENT_GOOGLE_BUSINESS = /^accounts\/[1-9][0-9]{0,24}\/locations\/[1-9][0-9]{0,24}$/;

/**
 * Les formes du code qu'un fichier peut nommer (« nommee ») : celles qu'aucun genre ne dit. Les trois de PandaDoc et le nom
 * d'expéditeur de MailerLite (lot N2) sont celles des écritures contrôlées (commun/ecritures.ts), qui les relisent dans le sas :
 * une seule définition. L'adresse d'expéditeur de MailerLite reprend celle d'un destinataire PandaDoc, la forme du sas.
 */
export const FORMES_NOMMEES = Object.freeze({
  propriete_search_console: PROPRIETE_SEARCH_CONSOLE,
  table_airtable: TABLE_AIRTABLE,
  document_pandadoc: DOCUMENT_PANDADOC,
  destinataire_pandadoc: DESTINATAIRE_PANDADOC,
  role_pandadoc: ROLE_PANDADOC,
  nom_expediteur_mailerlite: NOM_EXPEDITEUR_MAILERLITE,
  etablissement_google_business: ETABLISSEMENT_GOOGLE_BUSINESS,
  // Le bloc G (choix de Julien du 16.12.2026) : l'adresse d'un classeur, celle d'un document, le nom d'un onglet
  // (commun/adresses-google.ts, une seule définition).
  classeur_google: CLASSEUR_GOOGLE,
  document_google: DOCUMENT_GOOGLE,
  onglet_google: ONGLET_GOOGLE,
});
/** Une forme résolue : son genre, le nom de la forme du code pour « nommee », et l'expression qui juge la valeur reçue. */
export type FormeIdentifiant = Readonly<{ genre: DeclarationIdentifiant["genre"]; nom?: keyof typeof FORMES_NOMMEES; re: RegExp }>;

/** L'expression d'une déclaration résolue, ou le refus à son lieu. */
function resoudre(d: DeclarationIdentifiant, app: string, nom: string): FormeIdentifiant {
  const refus = (motif: string, ...cles: string[]): never => {
    throw new ApplicationsInvalides(`${lieu(app, "identifiants", nom, ...cles)} : ${motif}`);
  };
  if (d.genre === "nommee") {
    if (!Object.hasOwn(FORMES_NOMMEES, d.nom)) refus(`forme « ${d.nom} » inconnue`, "nom");
    const n = d.nom as keyof typeof FORMES_NOMMEES;
    return Object.freeze({ genre: d.genre, nom: n, re: FORMES_NOMMEES[n] });
  }
  // Les genres paramétrés, sans les paramètres des clés (commun/formes.ts) : la structure n'en laisse passer aucun.
  return Object.freeze({ genre: d.genre, re: batirForme(d, false, refus) });
}

/** Une déclaration écrite de façon stable, ses clés triées : deux déclarations identiques clé à clé s'écrivent pareil. */
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}` : JSON.stringify(v);

/**
 * Les formes de tous les fichiers, par nom, dans l'ordre des fichiers puis de leurs clés, gelées. Un nom d'une clé de
 * correspondance est refusé ; un nom déclaré dans deux fichiers (« uuids » : Linear et Notion) doit l'être à l'identique.
 */
export function tableIdentifiants(applications: readonly FichierApplication[]): Readonly<Record<string, FormeIdentifiant>> {
  const o: Record<string, FormeIdentifiant> = Object.create(null);
  const vus = new Map<string, readonly [string, string]>();
  for (const f of applications)
    for (const [nom, d] of Object.entries(f.identifiants ?? {})) {
      if (CLES_PRISES.includes(nom)) throw new ApplicationsInvalides(`${lieu(f.application, "identifiants", nom)} : nom déjà pris par une correspondance`);
      const ecrit = stable(d);
      const deja = vus.get(nom);
      if (deja) {
        if (deja[1] !== ecrit) throw new ApplicationsInvalides(`${lieu(f.application, "identifiants", nom)} : déclarée autrement dans ${deja[0]}.json`);
        continue;
      }
      vus.set(nom, [f.application, ecrit]);
      o[nom] = resoudre(d, f.application, nom);
    }
  return Object.freeze(Object.fromEntries(Object.entries(o)));
}
/** Les formes des fichiers livrés, lues au chargement. */
export const FORMES_IDENTIFIANTS = tableIdentifiants(APPLICATIONS);

const formeLue = (forme: string): FormeIdentifiant | undefined => (Object.hasOwn(FORMES_IDENTIFIANTS, forme) ? FORMES_IDENTIFIANTS[forme] : undefined);
/** Une forme du genre « uuid » : sa valeur est posée avec ses tirets. */
export const formeUuid = (forme: string): boolean => formeLue(forme)?.genre === "uuid";
/**
 * Les formes nommées qui portent un lien donné par le titulaire, pour une lecture seulement : la propriété Search Console (W7),
 * l'adresse d'un classeur ou d'un document Google (bloc G).
 */
const FORMES_DE_LIEN: ReadonlySet<string> = new Set(["propriete_search_console", "classeur_google", "document_google"]);
/** Une forme qui porte un lien donné par le titulaire (FORMES_DE_LIEN), pour une lecture seulement. */
export const formeDeLien = (forme: string): boolean => FORMES_DE_LIEN.has(formeLue(forme)?.nom ?? "");
/** Un lien donné par le titulaire à une lecture de workflow : le chemin dans les arguments, la forme déclarée qui l'a fait entrer. */
export type LienDonne = Readonly<{ chemin: string; forme: string }>;
/** Une valeur d'un lien donné, relue contre la forme qui l'a fait entrer (src/titulaire/moteur.ts, liensDonnes). */
export const lienDonneValide = (forme: string, v: unknown): boolean => formeDeLien(forme) && typeof v === "string" && formeLue(forme)!.re.test(v);
/** Le nom d'un onglet de classeur Google (bloc G) : posé entre apostrophes par le pont (commun/adresses-google.ts, plageDeLOnglet). */
export const formeOnglet = (forme: string): boolean => formeLue(forme)?.nom === "onglet_google";
/** Le nom de la forme nommée d'une forme déclarée, s'il en a un. */
export const nomDeForme = (forme: string): string | undefined => formeLue(forme)?.nom;
