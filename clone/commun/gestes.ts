// Les gestes des workflows (plan 26, sous-lot W1, « le pont ») : une étape d'un workflow nomme un geste d'une famille
// d'applications (« geste_<famille>__<geste> »), jamais une application. La table des gestes, à côté du catalogue
// (atelier/gabarits/catalogue/_gestes.json), dit pour chaque geste les applications qui savent le faire : l'outil de leur
// serveur, et quels champs du geste lui passent. Écrite et relue par MEGGA, livrée avec le code ; un fichier invalide empêche
// le clone de démarrer, jamais en silence.
//
// La table oriente, elle n'autorise rien : le genre réel d'un outil reste celui du sas (genreTiers, executerOutil). Le genre
// qu'elle donne ne sert qu'au suivi de souillure des workflows au chargement (commun/workflows.ts), et seulement pour durcir :
// un geste « lire » y est une lecture, dont le résultat est souillé ; à l'exécution, toute réponse d'un outil tiers l'est,
// quel que soit ce genre.
//
// W1 livrait un geste, branché sur le serveur d'essai (« essai », au catalogue des essais seulement). W3 ajoute ceux des
// applications du premier lot, écrits d'après le schéma de leurs outils relevé le 08.12.2026 (la version de chaque liste est
// notée dans la table) ; aucun nom n'est inventé. Pour les décrire, une correspondance peut aussi (W3) viser un champ
// imbriqué (« VendorRef.value », « Line.0.Amount »), poser une constante écrite par MEGGA, convertir une chaîne de chiffres en
// entier, déclarer des champs de texte libre de l'outil, et lire un identifiant du compte connecté (IDENTITES). Un geste
// « engager » peut enfin nommer les champs qu'une valeur lue peut remplir (« lus ») : jamais un identifiant ni une adresse.
// W5 pose un préfixe de MEGGA devant un numéro tapé (« prefixes ») ; W6 contrôle un identifiant tapé de forme UUID (« uuids »)
// ou de litige Stripe (« litiges »), et ajoute des champs de texte libre propres à une application (TEXTE_LIBRE_PAR_APPLICATION).
// W7 ajoute quatre formes fermées d'identifiants tapés (un fichier Google, un formulaire Typeform, une page Facebook, une
// propriété Search Console), et le nom d'un outil tiers coupé avec une empreinte au-delà de 64 signes (nomTiers).
// W8 ajoute trois champs de texte libre propres à Mailchimp, la forme fermée d'une audience Mailchimp, et une lecture déclarée
// pour une application à clé (LECTURES_DECLAREES_CLE).
// W9 ajoute les formes fermées d'un compte et d'un dépôt GitHub, la conversion des montants en micros d'une réponse lue
// (CONVERSIONS_MICROS) et le dépassement d'un budget calculé en code (DEPASSEMENTS).
// W10 nomme dans une correspondance de lecture la coupe fermée de sa réponse, faite par le relais (« coupe », COUPES_REPONSE,
// écrites dans commun/coupes.ts).
// W12 ajoute les formes fermées d'une base et d'une table Airtable, et les cellules d'une ligne (« cellules », CELLULES) : un
// objet dont les noms et les valeurs viennent de l'entrée du geste, pour une seule écriture écrite à part.
// W13 fait viser à cette écriture l'outil vivant du fournisseur (une liste de lignes, « records.0.fields »), et donne à son
// application une seule lecture, écrite à part aussi (CELLULES, `lecture`), coupée par le relais (COUPES_REPONSE).
// S2a (plan 29) : ces tables par application vivent dans le fichier de chaque application
// (atelier/gabarits/catalogue/_applications/<application>.json, lu par commun/tables-applications.ts), jamais dans la table
// des gestes ; ce module les rebâtit sous leur nom d'avant.
// S2b (plan 29) : les formes des identifiants tapés aussi (« identifiants », résolues par commun/identifiants.ts). Celles d'un
// fichier Google et d'une page Facebook, qu'aucune correspondance livrée ne nommait, en sont sorties.
// S2c (plan 29) : les identités du compte connecté, les commentaires contrôlés et les conversions des micros aussi
// (« identites », « commentaires_controles », « conversions_micros ») ; chacun choisit sa fonction par un nom d'une liste
// fermée de ce module (VALEURS_IDENTITE, COMPORTEMENTS_COMMENTAIRE, COMPORTEMENTS_MICROS), qui seule reste en code.

import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { COUPES_REPONSE, type CoupeReponse, type CoupeReponseDef } from "./coupes";
import { applicationCle, applicationDesWorkflows, champsExclusDe } from "./applications";
import { champsControles, champsFermes, cheminControle, cheminFermeListe, DESTINATAIRE_PANDADOC, DOCUMENT_PANDADOC, ECRITURES_CONTROLEES, extractionsDe, luControlePermis, ROLE_PANDADOC, valeurFermee } from "./ecritures";
import { enForme } from "./formes-unicode";
import { definition } from "./specialistes";
import { ADRESSES_ECRITES, formeAdresseGoogle, LETTRE_COLONNE_GOOGLE, LIGNE_GOOGLE, ONGLET_GOOGLE } from "./adresses-google";
import { CLES_FACULTATIVES, CLES_REQUISES, FORMES_IDENTIFIANTS, formeDeLien, nomDeForme, PROPRIETE_SEARCH_CONSOLE, TABLE_AIRTABLE } from "./identifiants";
import { APPLICATIONS, ApplicationsInvalides, lieu, parApplication, parCle, type DeclarationFicheLue, type FichierApplication } from "./tables-applications";

export const VERSION_GESTES = 1;
/** Le préfixe d'une étape qui vise un geste : « geste_<famille>__<geste> ». */
export const PREFIXE_GESTE = "geste_";
/** Le champ d'entrée qui choisit l'application quand plusieurs savent faire le geste : il ne part jamais vers l'outil. */
export const CHAMP_APPLICATION = "application";
/**
 * Les clés de texte libre (un sujet, un corps, une consigne) : les seules qu'un contenu lu peut remplir (commun/workflows.ts,
 * qui la reprend). Ici, un champ du geste de texte libre ne passe qu'à un champ de l'outil de texte libre : un contenu lu
 * n'atteint jamais, par la table, un identifiant ou une adresse.
 */
export const TEXTE_LIBRE: readonly string[] = ["sujet", "corps", "prompt", "titre", "requete", "texte", "description"];
/**
 * Les champs d'un outil d'application qui peuvent être déclarés de texte libre (« libres », W3) : un corps, un commentaire, une
 * note, un objet. Une liste fermée, par dernier segment du chemin : jamais « query », « where » ni le champ d'un langage de
 * requête (une requête écrite par un contenu lu lirait autre chose que ce que le workflow dit).
 */
export const TEXTE_LIBRE_OUTIL: readonly string[] = [
  "body", "body_text", "message_body", "commentary", "content", "note", "hs_note_body", "hs_task_body", "hs_task_subject",
  "subject", "caption", "Description", "PrivateNote",
];
/**
 * Les champs de texte libre qui ne valent que pour une application (W6) : le titre et le corps d'une tâche Linear, le titre et
 * le corps d'une page Notion, le texte des preuves d'un litige Stripe. W8 (choix de Julien du 11.12.2026) : l'objet, le texte
 * d'aperçu et le titre interne d'un brouillon de campagne Mailchimp, écrits par la rédaction. W11 (choix de Julien du
 * 12.12.2026) : le titre d'un article WordPress, le nom et le message d'un document à signer PandaDoc, chacun converti ou
 * contrôlé avant de partir (commun/ecritures.ts) ; un lien n'y passe que s'il est écrit tel quel par le titulaire. Déclarés
 * « libres » pour une autre application : refusés. Écrits dans le fichier de chaque application (S2a, « textes_libres ») :
 * par champ, les applications qui le déclarent, dans l'ordre des fichiers (commun/tables-applications.ts).
 */
export function tableTextesLibres(applications: readonly FichierApplication[]): Readonly<Record<string, readonly string[]>> {
  // Sans prototype : un champ nommé « toString » ou « valueOf » est une clé comme une autre, jamais une méthode héritée.
  const t: Record<string, string[]> = Object.create(null);
  for (const f of applications) for (const champ of f.textes_libres ?? []) (Object.hasOwn(t, champ) ? t[champ] : (t[champ] = [])).push(f.application);
  return Object.freeze(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Object.freeze(v)])));
}
export const TEXTE_LIBRE_PAR_APPLICATION: Readonly<Record<string, readonly string[]>> = tableTextesLibres(APPLICATIONS);
/** Un champ de texte libre pour cette application : de la liste commune, ou de sa liste propre. */
const librePour = (app: string, champ: string): boolean => TEXTE_LIBRE_OUTIL.includes(champ) || (Object.hasOwn(TEXTE_LIBRE_PAR_APPLICATION, champ) && TEXTE_LIBRE_PAR_APPLICATION[champ].includes(app));
/**
 * Le nom d'un outil tiers tel que le modèle le voit (W7, choix de Julien du 11.12.2026) : « t_<serveur>__<outil> », hors de
 * [A-Za-z0-9_-] remplacé dans le nom de l'outil. Une seule fonction pour l'instance qui garde la liste (src/titulaire/tiers.ts,
 * garder) et pour l'interprète qui appelle le geste (src/titulaire/workflows.ts, pont) : les deux tombent sur le même nom. Un
 * nom de NOM_TIERS_MAX signes ou moins reste tel quel, au signe près ; au-delà, son début, puis « _ » et l'empreinte du nom
 * entier déjà nettoyé, les signes remplacés (EMPREINTE_TIERS signes, en chiffres et minuscules) : deux noms bruts que le
 * remplacement confond (« a.b », « a_b ») ont la même empreinte, et garder n'en garde que le premier dans l'ordre des
 * noms. Le début « t_<serveur>__ » tient toujours dans celui qui est gardé : un serveur plus long que PREFIXE_TIERS_MAX
 * est refusé (une application, « c-<nom court> », en a 42 au plus).
 */
export const NOM_TIERS_MAX = 64;
const EMPREINTE_TIERS = 13;
/** Le début « t_<serveur>__ » d'un nom tiers, au plus : les signes que nomTiers garde avant l'empreinte. */
export const PREFIXE_TIERS_MAX = NOM_TIERS_MAX - EMPREINTE_TIERS - 1;
/** L'empreinte courte et synchrone d'un nom (FNV-1a sur 64 bits, en base 36) : elle sépare deux noms au même début. */
const empreinteCourte = (t: string): string => {
  let h = 0xcbf29ce484222325n;
  for (const o of new TextEncoder().encode(t)) h = BigInt.asUintN(64, (h ^ BigInt(o)) * 0x100000001b3n);
  return h.toString(36).padStart(EMPREINTE_TIERS, "0");
};
export function nomTiers(serveur: string, outil: string): string {
  if (`t_${serveur}__`.length > PREFIXE_TIERS_MAX) throw new Error("serveur d'outils : identifiant trop long");
  const plein = `t_${serveur}__${outil.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  if (plein.length <= NOM_TIERS_MAX) return plein;
  return `${plein.slice(0, PREFIXE_TIERS_MAX)}_${empreinteCourte(plein)}`;
}

/** Un préfixe écrit par MEGGA devant un numéro (« properties/ ») : des lettres minuscules, puis une barre oblique. */
const PREFIXE = /^[a-z]{1,32}\/$/;
/** Le numéro reçu pour un champ préfixé : des chiffres seuls, au plus 20. */
export const NUMERO_PREFIXE = /^\d{1,20}$/;
/** Un UUID reçu (une forme du genre « uuid »), écrit avec ses tirets : celui qui les porte reste tel quel. */
export const uuidAvecTirets = (v: string): string =>
  v.length === 32 ? `${v.slice(0, 8)}-${v.slice(8, 12)}-${v.slice(12, 16)}-${v.slice(16, 20)}-${v.slice(20)}` : v;

/**
 * Les identifiants reçus pour un document à signer PandaDoc (W11) : « documents_pandadoc » (un modèle ou un document),
 * « destinataires_pandadoc » (l'adresse du seul destinataire), « roles_pandadoc » (son rôle dans le modèle). Leurs formes sont
 * celles des écritures contrôlées (commun/ecritures.ts), qui les relisent dans le sas, nommées par le fichier de PandaDoc
 * (commun/identifiants.ts, FORMES_NOMMEES). Chacun tapé exactement par le titulaire, comme toute forme fermée.
 */
export { DESTINATAIRE_PANDADOC, DOCUMENT_PANDADOC, ROLE_PANDADOC };
/** Une propriété Search Console (W7) et une table Airtable (W12) : des formes nommées du code (commun/identifiants.ts). */
export { PROPRIETE_SEARCH_CONSOLE, TABLE_AIRTABLE };
/**
 * Les invisibles refusés dans un nom de table ou de colonne et dans la valeur d'une cellule Airtable (W12, relecture du
 * 12.12.2026) : tout signe ignorable par défaut (signes sans largeur, joints, U+034F, sélecteurs de variante, remplissages
 * hangul U+115F, U+1160, U+3164, U+FFA0, que les expressions lisent comme des lettres), tout \p{Cf} et le blanc braille
 * U+2800. Un accent combinant, visible, n'en est pas un.
 */
export const INVISIBLES_AIRTABLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/u;
/**
 * Les formes fermées d'un identifiant tapé (W6, W7, W8, W9, W11, W12) : le nom de la liste dans la correspondance, et la forme
 * de la valeur reçue. Chacune ne prend qu'une valeur écrite exactement dans la demande du titulaire (src/titulaire/workflows.ts,
 * pont). S2b (plan 29) : chacune est déclarée dans le fichier de son application (« identifiants »), un genre paramétré ou une
 * forme nommée du code, résolue par commun/identifiants.ts ; jamais écrite dans la table des gestes. L'ordre : celui des
 * fichiers, puis de leurs clés.
 */
export const FORMES_FERMEES: Readonly<Record<string, RegExp>> = Object.freeze(Object.fromEntries(Object.entries(FORMES_IDENTIFIANTS).map(([f, d]) => [f, d.re])));
export type FormeFermee = string;
const NOMS_FORMES: readonly string[] = Object.keys(FORMES_FERMEES);
/**
 * Les deux formes que le code lit par leur nom, pour la paire « compte/dépôt » de GitHub (W9) : src/titulaire/workflows.ts,
 * paireGithub, et les vérifications des liens exigés et des commentaires contrôlés. Écrites une fois ici ; absentes des
 * fichiers des applications, le chargement échoue (relecture de S2b, 13.12.2026).
 */
export const FORME_COMPTE_GITHUB = "proprietaires_github";
export const FORME_DEPOT_GITHUB = "depots_github";
for (const f of [FORME_COMPTE_GITHUB, FORME_DEPOT_GITHUB])
  if (!Object.hasOwn(FORMES_FERMEES, f)) throw new ApplicationsInvalides(`forme « ${f} » lue par le code, absente des fichiers des applications`);
/** La forme fermée d'un chemin de l'outil, s'il en a une. */
export const formeDe = (c: Correspondance, chemin: string): FormeFermee | undefined => NOMS_FORMES.find((f) => c[f]?.includes(chemin));

/**
 * Les cellules d'une ligne (W12, choix de Julien du 12.12.2026), écrites dans le fichier de leur application
 * (atelier/gabarits/catalogue/_applications/<application>.json, « cellules »), jamais dans la table des gestes : pour une application, la
 * seule écriture que ses correspondances peuvent appeler (`outil`), le chemin de l'objet de la ligne (`chemin`), et les seuls
 * autres chemins qu'elles posent, chacun à sa forme fermée et toujours posé (`formes`). Une application d'ici est fermée :
 * aucun autre outil, ni constante (pas de conversion des valeurs par l'application, pas de colonne créée), ni texte libre, ni
 * valeur lue.
 *
 * W13 (relevé du 12.12.2026) : l'outil d'une seule ligne est déprécié chez le fournisseur, et le relais écarte les outils
 * dépréciés ; l'écriture vise celui qui crée une liste de lignes (dix au plus). L'objet de la ligne est posé dans la première
 * (`chemin`, « <liste>.0.<ligne> ») ; `liste` et `ligne` disent où le sas lit les cellules de chaque ligne, qu'un agent qui
 * appelle l'outil en direct peut envoyer à plusieurs (src/titulaire/tiers.ts, cellulesJointes). Et une seule lecture
 * (`lecture`) : son outil, la coupe fermée de sa réponse, et ses constantes exactes ; les mêmes `formes` y sont posées, rien
 * d'autre (ni filtre, ni curseur, ni colonnes choisies).
 *
 * La correspondance nomme ses paires (« cellules ») : pour chacune, le champ du geste qui porte le nom d'une colonne et celui
 * qui porte sa valeur, deux chaînes de l'entrée. Le pont en fait l'objet de la ligne : chaque nom de colonne à sa forme
 * (`colonne`), une seule fois ; chaque valeur une chaîne non vide sans invisible (valeurCelluleValide) ; une paire vide (ni
 * nom ni valeur) est laissée, une paire à moitié vide fait échouer l'étape, et une ligne sans cellule aussi. Les mêmes règles
 * refusent l'entrée dès le lancement (src/titulaire/workflows.ts, cellulesValides). La valeur part telle quelle, en texte :
 * le sas la juge comme tout argument d'un outil tiers (une donnée sensible refusée, un lien que le titulaire n'a pas donné
 * marqué, l'action toujours proposée dans un workflow), et juge aussi les valeurs de la ligne mises bout à bout
 * (src/titulaire/tiers.ts, cellulesJointes) : un numéro coupé entre deux cellules est refusé.
 */
export type CellulesDef = Readonly<{
  outil: string;
  chemin: string;
  liste: string;
  ligne: string;
  formes: Readonly<Record<string, FormeFermee>>;
  colonne: RegExp;
  lecture?: Readonly<{ outil: string; coupe: CoupeReponse; constantes: Readonly<Record<string, Scalaire>> }>;
  /**
   * W15 (choix de Julien du 14.12.2026) : la recherche d'une ligne, une colonne et sa valeur. La correspondance n'a qu'une paire
   * de cellules ; le pont en bâtit seul la formule, `{<colonne>} = "<valeur>"`, posée à `formule` (formuleCellule). Aucune
   * formule écrite dans un fichier, aucune tapée. Son outil, sa coupe et ses constantes exactes ; les mêmes `formes`.
   */
  recherche?: Readonly<{ outil: string; coupe: CoupeReponse; formule: string; constantes: Readonly<Record<string, Scalaire>> }>;
  /**
   * W15 : la modification d'une ligne, par son identifiant (une forme fermée de `formes`, tapée par le titulaire, jamais lue
   * dans une réponse). L'objet des cellules est posé à `chemin` ; ses seuls autres chemins, chacun à sa forme.
   */
  modification?: Readonly<{ outil: string; chemin: string; formes: Readonly<Record<string, FormeFermee>> }>;
}>;
/**
 * Le nom d'une colonne Airtable : 1 à 100 lettres, chiffres ou espaces, et « _ ' ’ ( ) . , & % # ° / + - ? ! » et les
 * symboles monétaires (\p{Sc} : « Montant (€) », « Payé ? »), une lettre ou un chiffre au début. Ni « : », ni « @ », ni
 * guillemet, ni crochet, ni accolade, ni fin de ligne, ni émoji, ni aucun invisible (INVISIBLES_AIRTABLE) ; un accent
 * combinant reste permis.
 */
export const COLONNE_AIRTABLE = /^(?![^]*[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800])(?=.{1,100}$)[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}\p{Sc} _'’().,&%#°/+?!-]*[\p{L}\p{M}\p{N}\p{Sc}).%#°?!])?$/u;
/** Les colonnes nommées par un fichier d'application (« colonne »), chacune à sa forme. */
export const COLONNES = Object.freeze({ airtable: COLONNE_AIRTABLE });
/**
 * Les cellules de chaque application, depuis ses fichiers : ses formes, de FORMES_FERMEES, et sa colonne, de COLONNES. La
 * lecture d'Airtable (W13) : cent lignes de la table, une seule page ; sans « maxRecords », le fournisseur lirait toutes les
 * pages. Les valeurs en JSON, jamais mises en texte par l'application (« cellFormat »).
 */
export function tableCellules(applications: readonly FichierApplication[]): Readonly<Record<string, CellulesDef>> {
  return parApplication(applications, "cellules", (d, app) => {
    for (const [ch, f] of Object.entries(d.formes))
      if (!Object.hasOwn(FORMES_FERMEES, f)) throw new ApplicationsInvalides(`${lieu(app, "cellules", "formes", ch)} : forme « ${f} » inconnue`);
    for (const [ch, f] of Object.entries(d.modification?.formes ?? {}))
      if (!Object.hasOwn(FORMES_FERMEES, f)) throw new ApplicationsInvalides(`${lieu(app, "cellules", "modification", "formes", ch)} : forme « ${f} » inconnue`);
    if (!Object.hasOwn(COLONNES, d.colonne)) throw new ApplicationsInvalides(`${lieu(app, "cellules", "colonne")} : colonne « ${d.colonne} » inconnue`);
    return Object.freeze({
      outil: d.outil, chemin: d.chemin, liste: d.liste, ligne: d.ligne, formes: d.formes as Readonly<Record<string, FormeFermee>>, colonne: COLONNES[d.colonne as keyof typeof COLONNES],
      ...(d.lecture ? { lecture: d.lecture } : {}),
      ...(d.recherche ? { recherche: d.recherche } : {}),
      ...(d.modification ? { modification: d.modification as CellulesDef["modification"] } : {}),
    });
  });
}
export const CELLULES: Readonly<Record<string, CellulesDef>> = tableCellules(APPLICATIONS);
/** Les paires d'une correspondance, au plus : un nom de colonne et sa valeur chacune. */
export const CELLULES_MAX = 8;
/** Les cellules écrites pour cette application, ou rien. */
export const cellulesDe = (application: string): CellulesDef | undefined => (Object.hasOwn(CELLULES, application) ? CELLULES[application] : undefined);

/**
 * Les grilles (lot A8, choix de Julien du 17.12.2026) : les écritures d'un tableur qui placent chaque valeur par la lettre de sa
 * colonne, et non par son nom, écrites dans le fichier de leur application (« grilles »), par outil. Un ajout : la plage, l'onglet
 * entier entre apostrophes (ongletEntier), et une seule ligne, chaque valeur au rang de sa lettre, null ailleurs. Une
 * modification : une cellule par paire, « '<onglet>'!<lettre><ligne> » (celluleDeLOnglet), huit au plus ; rien hors des
 * colonnes nommées. Les constantes exactes de chaque correspondance de l'outil (« RAW » chez Google : une valeur qui commence
 * par « = » reste un texte, jamais une formule).
 */
export type GrilleDef = Readonly<
  | { genre: "ajout"; plage: string; valeurs: string; constantes: Readonly<Record<string, Scalaire>> }
  | { genre: "modification"; donnees: string; constantes: Readonly<Record<string, Scalaire>> }
>;
export const GRILLES: Readonly<Record<string, Readonly<Record<string, GrilleDef>>>> = parApplication(APPLICATIONS, "grilles", (o) =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(o).map(([outil, d]) => [
        outil,
        Object.freeze(d.donnees !== undefined ? { genre: "modification" as const, donnees: d.donnees, constantes: d.constantes } : { genre: "ajout" as const, plage: d.plage!, valeurs: d.valeurs!, constantes: d.constantes }),
      ]),
    ),
  ),
);
/** La grille de cet outil de cette application, ou rien. */
export const grilleDe = (application: string, outil: string): GrilleDef | undefined =>
  Object.hasOwn(GRILLES, application) && Object.hasOwn(GRILLES[application], outil) ? GRILLES[application][outil] : undefined;
/** La forme d'un champ du geste que la grille d'une correspondance lit : le nom de l'onglet, ou le numéro de la ligne. */
export const formeDeGrille = (c: Readonly<{ grille?: { onglet: string; ligne?: string } }>, champ: string): RegExp | undefined =>
  c.grille?.onglet === champ ? ONGLET_GOOGLE : c.grille?.ligne !== undefined && c.grille.ligne === champ ? LIGNE_GOOGLE : undefined;
/** Un nom de colonne reçu à la forme de son application, jamais un nom du prototype. */
export const colonneValide = (d: Readonly<{ colonne: RegExp }>, nom: unknown): nom is string => typeof nom === "string" && d.colonne.test(nom) && !INTERDITS.has(nom);
/** La valeur d'une cellule : une chaîne non vide, sans aucun invisible (INVISIBLES_AIRTABLE). */
export const valeurCelluleValide = (v: unknown): v is string => typeof v === "string" && v !== "" && !INVISIBLES_AIRTABLE.test(v);

/**
 * Où vont les cellules d'une correspondance (W15) : le chemin où le pont pose l'objet de la ligne (ou la formule d'une
 * recherche), la forme d'un nom de colonne, et les formes exactes des autres chemins quand l'application est de CELLULES.
 * Pour une application de CELLULES : son écriture (la ligne créée), sa modification, ou sa recherche (`formule`, reconnue
 * à sa coupe : la lecture de la table a le même outil). Pour une application des écritures contrôlées (Coda) : le seul champ
 * converti en « cellules » de l'outil, que le sas et le Worker relisent ; un nom de colonne à la forme d'Airtable, la plus
 * étroite. undefined : l'outil ne reçoit pas de cellules.
 */
export type UsageCellules = Readonly<{ chemin: string; colonne: RegExp; formes?: Readonly<Record<string, FormeFermee>>; formule?: true; grille?: GrilleDef }>;
export function usageCellules(application: string, outil: string, coupe?: string): UsageCellules | undefined {
  // Une grille (lot A8) : les paires par la lettre de leur colonne, posées à la ligne (ajout) ou aux cellules (modification).
  const g = grilleDe(application, outil);
  if (g) return { chemin: g.genre === "ajout" ? g.valeurs : g.donnees, colonne: LETTRE_COLONNE_GOOGLE, grille: g };
  const d = cellulesDe(application);
  if (d) {
    if (outil === d.outil) return { chemin: d.chemin, colonne: d.colonne, formes: d.formes };
    if (d.modification && outil === d.modification.outil) return { chemin: d.modification.chemin, colonne: d.colonne, formes: d.modification.formes };
    if (d.recherche && outil === d.recherche.outil && coupe === d.recherche.coupe) return { chemin: d.recherche.formule, colonne: d.colonne, formes: d.formes, formule: true };
    return undefined;
  }
  const champs = champsControles(application, outil);
  const champ = champs ? Object.keys(champs).find((k) => champs[k] === "cellules") : undefined;
  return champ !== undefined ? { chemin: champ, colonne: COLONNE_AIRTABLE } : undefined;
}
/**
 * Un outil qui reçoit des cellules : tout outil d'une application de CELLULES (Airtable, dont le serveur officiel a des outils
 * aux noms inconnus d'avance), ou, ailleurs, une écriture contrôlée dont un champ est en « cellules » (update_row_by_id de
 * Coda), jamais les autres outils de l'application (create_page, update_page).
 */
export const recoitDesCellules = (application: string, outil: string): boolean =>
  !!cellulesDe(application) || !!grilleDe(application, outil) || Object.values(champsControles(application, outil) ?? {}).includes("cellules");
/**
 * La valeur d'une recherche (W15) : une valeur de cellule (valeurCelluleValide), sans guillemet double, ni droit, ni
 * typographique (« “ ” „ ‟ », les chevrons, « ″ », « ‶ », le guillemet pleine chasse), au cas où l'analyseur de formules en
 * prendrait un pour le sien, sans barre oblique inverse ni aucun signe de contrôle, que la formule ne pourrait pas tenir
 * entre ses guillemets ; refusée, jamais échappée. L'apostrophe typographique (« L’atelier ») reste permise : la formule tient
 * entre guillemets doubles.
 */
export const valeurRechercheValide = (v: unknown): v is string =>
  valeurCelluleValide(v) && !/["\\\p{Cc}\u00AB\u00BB\u201C-\u201F\u2039\u203A\u2033\u2036\uFF02]/u.test(v);
/** La formule d'une recherche (W15), bâtie par le code seul, d'un nom de colonne et d'une valeur déjà contrôlés. */
export const formuleCellule = (colonne: string, valeur: string): string => `{${colonne}} = "${valeur}"`;

/**
 * Les filtres d'une réponse lue (relecture de W8, choix de Julien du 11.12.2026), écrits dans le fichier de leur application
 * (atelier/gabarits/catalogue/_applications/<application>.json, « filtres »), jamais dans la table des gestes : chacun pour
 * une seule lecture (son application et son outil, que le chargeur compare), avec le chemin d'une valeur dans chaque élément de
 * la liste rendue et sa comparaison : « adresse », égale sans tenir compte des majuscules ; « entier », le même nombre entier.
 * La correspondance d'un geste « lire » nomme ses filtres et, pour chacun, le champ du geste auquel la valeur doit être égale
 * (« filtres ») ; l'interprète ne garde que les éléments qui passent tous les filtres, avant que la réponse n'aille à une étape
 * ou au relevé des noms vus. Une réponse qui n'est pas exactement une liste JSON fait échouer l'étape : aucun modèle ne voit un
 * autre élément. Ceux de WooCommerce : l'adresse de facturation d'une commande (« email_facturation ») et l'id d'une
 * commande, jamais le numéro montré au client (« id_commande »).
 */
export type FiltreDef = Readonly<{ application: string; outil: string; chemin: readonly string[]; comparaison: "adresse" | "entier" }>;
export const FILTRES_REPONSE: Readonly<Record<string, FiltreDef>> = parCle(APPLICATIONS, "filtres", (d, application) => ({ application, ...d }));
export type FiltreReponse = string;

/** Les sections des fichiers qui choisissent une fonction du code par son nom (S2c). */
type SectionComportement = "identites" | "conversions_micros" | "commentaires_controles";
/**
 * Une table de comportements, depuis les fichiers (S2c) : chaque définition de la section de chaque fichier, dans l'ordre des
 * fichiers puis de leurs clés, avec son application. Le nom qu'elle choisit (`cle`) est de la liste fermée `noms`, sinon refusé
 * à son lieu ; une définition déjà lue dans un autre fichier est refusée ; un nom de la liste qu'aucune ne choisit aussi.
 * Aucun repli. Chaque définition est gelée si `geler`, la table toujours.
 */
function parComportement<S extends SectionComportement, T>(
  applications: readonly FichierApplication[],
  section: S,
  cle: "valeur" | "comportement",
  noms: readonly string[],
  lire: (d: NonNullable<FichierApplication[S]>[string], application: string, nom: string) => T,
  geler = true,
): Readonly<Record<string, T>> {
  const quoi = (n: string) => (cle === "valeur" ? `valeur « ${n} »` : `comportement « ${n} »`);
  const o: Record<string, T> = {};
  const ou = new Map<string, string>();
  const choisis = new Set<string>();
  for (const f of applications)
    for (const [nom, d] of Object.entries((f[section] ?? {}) as Readonly<Record<string, NonNullable<FichierApplication[S]>[string]>>)) {
      const deja = ou.get(nom);
      if (deja !== undefined) throw new ApplicationsInvalides(`${lieu(f.application, section, nom)} : déjà dans ${deja}.json`);
      ou.set(nom, f.application);
      const choisi = (d as Readonly<Record<string, string>>)[cle];
      if (!noms.includes(choisi)) throw new ApplicationsInvalides(`${lieu(f.application, section, nom, cle)} : ${quoi(choisi)} ${cle === "valeur" ? "inconnue" : "inconnu"}`);
      choisis.add(choisi);
      const v = lire(d, f.application, nom);
      o[nom] = geler ? Object.freeze(v) : v;
    }
  for (const n of noms) if (!choisis.has(n)) throw new ApplicationsInvalides(`${section} : ${quoi(n)} choisi${cle === "valeur" ? "e" : ""} par aucun fichier`);
  return Object.freeze(o);
}

/**
 * Les montants en micros d'une réponse lue (W9, choix de Julien du 11.12.2026), écrits dans le fichier de leur application
 * (atelier/gabarits/catalogue/_applications/<application>.json, « conversions_micros », S2c), jamais dans la table : pour une
 * seule lecture (son application et son outil), la liste des lignes de sa réponse (`lignes`, une clé de l'objet rendu) et,
 * dans chaque ligne, les chemins d'un montant en millionièmes de la devise du compte. La passerelle masque toute suite de sept
 * chiffres (passerelle/src/pseudonymes.ts) : écrit en micros, un franc en a déjà sept, et la rédaction ne verrait aucun
 * montant. L'interprète remplace chacun par sa valeur en unités, à deux décimales, avant que la réponse n'aille à une étape ou
 * au relevé des noms vus (src/titulaire/workflows.ts, pont) ; la clé reste celle de la réponse. Les chemins sont ceux que la
 * régie rend pour les champs de la requête (« metrics.cost_micros » devient « metrics.costMicros »).
 *
 * La conversion ne règle pas tout le masquage : un montant d'un million d'unités ou plus (« 1000000.00 ») a encore sept
 * chiffres de suite, et la passerelle le masque toujours. La rédaction le lit comme un jeton, que la passerelle rend à sa
 * vraie valeur au retour s'il est recopié tel quel ; les consignes qui lisent ces montants disent qu'un montant masqué n'est
 * jamais deviné. Ce qui se calcule sur un montant (le dépassement d'un budget, DEPASSEMENTS) se fait ici, en code, sur les
 * vrais montants, avant tout masquage.
 */
export type MicrosDef = Readonly<{ application: string; outil: string; lignes: string; chemins: readonly (readonly string[])[]; vide: readonly string[]; videAvec: string }>;
/**
 * Les conversions que le code sait faire, chacune par son nom (S2c) : « micros_en_unites », chaque montant en micros d'une
 * ligne écrit en unités à deux décimales, et toute autre clé en « micros » refusée (convertirMicros).
 */
export const COMPORTEMENTS_MICROS: readonly string[] = Object.freeze(["micros_en_unites"]);
/**
 * Un seul nom par liste tant que le code n'aiguille pas sur le nom choisi (relecture de S2c) : convertirMicros et
 * commentaireRefuse font un seul comportement. Un second nom demande d'abord son aiguillage, sinon le premier s'appliquerait
 * en silence ; le clone ne démarre pas.
 */
function unSeulComportement(liste: string, noms: readonly string[]): void {
  if (noms.length !== 1) throw new ApplicationsInvalides(`${liste} : ${noms.length} comportements, sans aiguillage sur le nom choisi`);
}
unSeulComportement("COMPORTEMENTS_MICROS", COMPORTEMENTS_MICROS);
/**
 * Les conversions des micros, depuis les fichiers (« conversions_micros », S2c) : par nom, l'application du fichier et sa
 * lecture, gelées jusqu'au bout ; le comportement choisi est vérifié, jamais gardé. Celle de la régie (« googleads_gaql ») :
 * les résultats d'une requête GAQL, la dépense et le budget quotidien. Sans ligne, la régie rend le masque des champs lus et
 * l'identifiant de sa requête, sans liste de résultats (correction de Julien du 11.12.2026, la réponse vide reconnue) ; le
 * masque des champs, toujours (`videAvec`, relecture du 11.12.2026).
 */
export function tableConversionsMicros(applications: readonly FichierApplication[]): Readonly<Record<string, MicrosDef>> {
  return parComportement(applications, "conversions_micros", "comportement", COMPORTEMENTS_MICROS, (d, application) => ({
    application, outil: d.outil, lignes: d.lignes, chemins: d.chemins, vide: d.vide, videAvec: d.vide_avec,
  }));
}
export const CONVERSIONS_MICROS: Readonly<Record<string, MicrosDef>> = tableConversionsMicros(APPLICATIONS);
/** La conversion des micros d'une lecture, s'il y en a une pour cette application et cet outil. */
export const conversionMicros = (application: string, outil: string): MicrosDef | undefined =>
  Object.values(CONVERSIONS_MICROS).find((d) => d.application === application && d.outil === outil);
/** Un montant en micros : des chiffres, au plus 18, ou un entier sûr positif ou nul. */
const MICROS = /^\d{1,18}$/;
/** Une clé qui dit un montant en micros, sous n'importe quelle casse (« costMicros », « cost_micros »). */
const CLE_MICROS = /micros$/i;
const PROFONDEUR_MICROS = 32;
/**
 * Un montant en micros écrit en unités, à deux décimales, arrondi au centime le plus proche (la moitié vers le haut) ; null
 * pour toute autre valeur.
 */
export function enUnites(v: unknown): string | null {
  const brut = typeof v === "string" ? v : typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
  if (brut === null || !MICROS.test(brut)) return null;
  const centimes = (BigInt(brut) + 5000n) / 10000n;
  return `${centimes / 100n}.${String(centimes % 100n).padStart(2, "0")}`;
}
/**
 * Les signes dont la forme simple (NFKC) est « " » ou « \ » : « ＂ » (U+FF02), « ＼ » (U+FF3C) et « ﹨ » (U+FE68), les trois
 * seuls de tout Unicode (relevé du 11.12.2026, relu par un essai sur chaque point de code). Une réponse tiers passe en NFKC
 * avant que l'interprète ne la relise (src/titulaire/tiers.ts, texteNettoye) : écrits dans un nom, ils y deviennent des
 * guillemets ou des échappements qui ferment une chaîne et posent d'autres éléments, sans clé en double, et le JSON relu est
 * alors exactement celui du texte. Une réponse dont le texte reçu, avant la NFKC, en porte un est refusée par le filtre (W8)
 * et la conversion (W9) (src/titulaire/workflows.ts, reecrireReponse).
 */
export const RAMENES_A_GUILLEMET = /[\uFF02\uFF3C\uFE68]/u;

/**
 * Une réponse sans liste de lignes, reconnue comme vide (W9, correction de Julien du 11.12.2026) : chacune de ses clés est
 * l'une de celles que la lecture rend sans ligne (`vide`), chacune une chaîne, et celle que la lecture rend toujours
 * (`videAvec`) est présente : `{}` n'en est pas une (relecture du 11.12.2026). Toute autre forme (une enveloppe « data »
 * autour des résultats, une liste sous un autre nom) n'est jamais lue comme « aucune ligne ».
 */
const reponseVide = (x: Record<string, unknown>, def: MicrosDef): boolean =>
  Object.hasOwn(x, def.videAvec) && Object.entries(x).every(([k, v]) => def.vide.includes(k) && typeof v === "string");
/** Les lignes d'une réponse relue : sa liste, une liste vide pour une réponse vide reconnue (reponseVide), sinon null. */
const lignesDe = (x: Record<string, unknown>, def: MicrosDef): unknown[] | null => {
  if (!Object.hasOwn(x, def.lignes)) return reponseVide(x, def) ? [] : null;
  const l = x[def.lignes];
  return Array.isArray(l) ? l : null;
};
/** Un objet JSON dont le texte est exactement celui de l'objet relu, ou null. */
const objetExact = (texte: string): Record<string, unknown> | null => {
  let x: unknown;
  try {
    x = JSON.parse(texte);
  } catch {
    return null;
  }
  return objet(x) && JSON.stringify(x) === texte ? x : null;
};

/**
 * La réponse d'une lecture, ses montants en micros convertis (CONVERSIONS_MICROS), en JSON compact ; null si elle est refusée.
 * Fermée comme le filtre de W8 : une réponse qui n'est pas un objet JSON dont le texte est exactement celui de l'objet relu
 * (`JSON.stringify(x) !== texte` : des clés en double, des blancs, un échappement) ; une
 * liste de lignes qui n'en est pas une, une ligne qui n'est pas un objet ; un montant qui n'a pas la forme d'un nombre de
 * micros ; et toute autre clé en « micros », à n'importe quelle profondeur et hors des chemins écrits ici (une réponse rendue
 * sous d'autres noms ne passe jamais avec ses micros). Une réponse sans liste de lignes ne passe, telle quelle, que si elle
 * est vide et reconnue comme telle (reponseVide).
 */
export function convertirMicros(texte: string, def: MicrosDef): string | null {
  const x = objetExact(texte);
  if (x === null) return null;
  const lignes = lignesDe(x, def);
  if (lignes === null) return null;
  for (const ligne of lignes) {
    if (!objet(ligne)) return null;
    for (const ch of def.chemins) {
      const parent = ch.slice(0, -1).reduce<unknown>((o, k) => (objet(o) && Object.hasOwn(o, k) ? o[k] : undefined), ligne);
      const cle = ch[ch.length - 1];
      if (parent === undefined || (objet(parent) && !Object.hasOwn(parent, cle))) continue;
      if (!objet(parent)) return null;
      const u = enUnites(parent[cle]);
      if (u === null) return null;
      parent[cle] = u;
    }
  }
  // Toute clé en « micros » restante : une valeur de micros qui n'a pas été convertie. Les chemins convertis portent désormais
  // une valeur en unités, que l'on reconnaît à son point.
  const reste = (v: unknown, p: string[]): boolean => {
    if (p.length > PROFONDEUR_MICROS) return true;
    if (Array.isArray(v)) return v.some((y, i) => reste(y, [...p, String(i)]));
    if (!objet(v)) return false;
    return Object.entries(v).some(([k, y]) => {
      const ici = [...p, k];
      if (CLE_MICROS.test(k)) {
        const converti = ici[0] === def.lignes && /^\d+$/.test(ici[1]) && def.chemins.some((c) => ici.length === c.length + 2 && c.every((s, i) => ici[i + 2] === s));
        if (!converti || typeof y !== "string" || !/^\d{1,13}\.\d{2}$/.test(y)) return true;
        return false;
      }
      return reste(y, ici);
    });
  };
  if (reste(x, [])) return null;
  return JSON.stringify(x);
}

/**
 * Le dépassement du budget d'une campagne (W9, correction de Julien du 11.12.2026), écrit dans le fichier de son application
 * (atelier/gabarits/catalogue/_applications/<application>.json, « depassements »), jamais dans la table des gestes : pour un
 * seul geste, MEGGA décide en code quelles lignes de la réponse dépassent, et la rédaction ne fait plus que les mettre en
 * forme ; un nom écrit par d'autres ne choisit jamais ce qui part, ni si quelque chose part. Une ligne dépasse quand sa
 * dépense du mois est plus haute que son budget quotidien fois les jours écoulés du mois, aujourd'hui compris, à l'horloge de
 * MEGGA. Le mois de la requête (« THIS_MONTH ») est celui du fuseau du compte publicitaire : les jours se comptent à ce
 * fuseau (`fuseau`), demandé par la requête et lu dans chaque ligne, jamais à celui du titulaire. Le calcul se fait sur les
 * montants en micros reçus, avant leur conversion (CONVERSIONS_MICROS) et avant tout masquage : la passerelle ne voit que ce
 * qui part ensuite vers un modèle. `plafond` : la limite de la requête écrite dans la table (« LIMIT 50 »), relue au
 * chargement ; une réponse qui l'atteint a pu laisser des campagnes de côté, et l'interprète le dit après les données
 * (src/titulaire/workflows.ts, convertirReponse). Celui de la régie (« publicite__budget ») : la dépense du mois contre le
 * budget quotidien, au fuseau du compte.
 */
export type DepassementDef = Readonly<{
  conversion: MicrosDef;
  depense: readonly string[];
  budget: readonly string[];
  /** Le champ de la requête qui dit le fuseau du compte, et son chemin dans chaque ligne de la réponse. */
  fuseau: Readonly<{ requete: string; chemin: readonly string[] }>;
  plafond: number;
}>;
/** La conversion des micros nommée par un fichier d'application, ou le refus à son lieu. */
const conversionNommee = (nom: string, ...ou: Parameters<typeof lieu>): MicrosDef => {
  if (!Object.hasOwn(CONVERSIONS_MICROS, nom)) throw new ApplicationsInvalides(`${lieu(...ou)} : conversion « ${nom} » inconnue`);
  return CONVERSIONS_MICROS[nom];
};
/** Les dépassements, depuis les fichiers : la conversion par son nom (CONVERSIONS_MICROS). */
export function tableDepassements(applications: readonly FichierApplication[]): Readonly<Record<string, DepassementDef>> {
  return parCle(applications, "depassements", (d, app, geste) => ({ ...d, conversion: conversionNommee(d.conversion, app, "depassements", geste, "conversion") }));
}
export const DEPASSEMENTS: Readonly<Record<string, DepassementDef>> = tableDepassements(APPLICATIONS);
/** Le dépassement d'un geste, pour l'application et l'outil de sa conversion seulement. */
export const depassementDe = (geste: string, application: string, outil: string): DepassementDef | undefined => {
  const d = Object.hasOwn(DEPASSEMENTS, geste) ? DEPASSEMENTS[geste] : undefined;
  return d && d.conversion.application === application && d.conversion.outil === outil ? d : undefined;
};
/**
 * Un nom de fuseau horaire de la base IANA (« America/Los_Angeles », « UTC »), de la forme que la configuration demande
 * (commun/config.ts, fuseauConnu) : jamais un décalage écrit en chiffres (« +05:00 »).
 */
const NOM_FUSEAU = /^[A-Z][A-Za-z0-9_+-]{0,40}(?:\/[A-Z][A-Za-z0-9_+-]{0,40}){0,2}$/;
/**
 * Le jour du mois (1 à 31) d'un instant dans un fuseau horaire, ou null si le fuseau n'a pas la forme d'un nom IANA ou si
 * le moteur ne le connaît pas (Intl.DateTimeFormat le refuse).
 */
export function jourDuMois(fuseau: unknown, instant: number): number | null {
  if (typeof fuseau !== "string" || !NOM_FUSEAU.test(fuseau) || !Number.isFinite(instant)) return null;
  let jour: string | undefined;
  try {
    jour = new Intl.DateTimeFormat("en-US", { timeZone: fuseau, day: "numeric" }).formatToParts(new Date(instant)).find((p) => p.type === "day")?.value;
  } catch {
    return null;
  }
  const n = Number(jour);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}
/**
 * Les lignes d'une réponse qui dépassent (DEPASSEMENTS), la réponse rendue avec elles seules, en JSON compact, toujours en
 * micros ; `lues`, les lignes reçues ; null si elle est refusée. Fermée comme la conversion : un objet JSON dont le texte est
 * exactement celui de l'objet relu, une liste de lignes qui en est une (sans elle, une réponse vide reconnue seulement,
 * reponseVide), et dans chaque ligne une dépense et un budget de la forme d'un nombre de micros (une ligne sans l'un d'eux ne
 * se compare pas : la réponse entière est refusée). Le fuseau du compte : un nom IANA que le moteur connaît, le même sur
 * toutes les lignes, sinon la réponse est refusée ; les jours écoulés du mois sont comptés à ce fuseau à l'instant
 * `maintenant`.
 */
export function garderDepassements(texte: string, def: DepassementDef, maintenant: number): { texte: string; gardees: number; lues: number } | null {
  if (!Number.isFinite(maintenant)) return null;
  const x = objetExact(texte);
  if (x === null) return null;
  const lignes = lignesDe(x, def.conversion);
  if (lignes === null) return null;
  const lire = (ligne: unknown, ch: readonly string[]): unknown => ch.reduce<unknown>((o, k) => (objet(o) && Object.hasOwn(o, k) ? o[k] : undefined), ligne);
  const micros = (ligne: unknown, ch: readonly string[]): bigint | null => {
    const v = lire(ligne, ch);
    const brut = typeof v === "string" ? v : typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
    return brut !== null && MICROS.test(brut) ? BigInt(brut) : null;
  };
  // Un seul fuseau pour toute la réponse : celui du compte, le même sur chaque ligne.
  const fuseaux = new Set(lignes.map((l) => lire(l, def.fuseau.chemin)));
  if (fuseaux.size > 1) return null;
  const jours = lignes.length ? jourDuMois([...fuseaux][0], maintenant) : 1;
  if (jours === null) return null;
  const gardees: unknown[] = [];
  for (const ligne of lignes) {
    const depense = micros(ligne, def.depense);
    const budget = micros(ligne, def.budget);
    if (!objet(ligne) || depense === null || budget === null) return null;
    if (depense > budget * BigInt(jours)) gardees.push(ligne);
  }
  if (Object.hasOwn(x, def.conversion.lignes)) x[def.conversion.lignes] = gardees;
  return { texte: JSON.stringify(x), gardees: gardees.length, lues: lignes.length };
}

/**
 * Les lectures dont la limite est dite par MEGGA (W9, correction de Julien du 11.12.2026), écrites dans le fichier de leur
 * application (atelier/gabarits/catalogue/_applications/<application>.json, « coupes_dites »), jamais dans la table des gestes :
 * pour un seul geste, la limite de sa requête (« LIMIT 50 »), relue au chargement ; une réponse qui compte autant de lignes a
 * pu en laisser de côté, et l'interprète ajoute sa ligne de coupe après les données (src/titulaire/workflows.ts,
 * convertirReponse), comme pour l'alerte de budget (DEPASSEMENTS). La consigne ne compte plus les lignes elle-même. Celle de
 * la régie (« publicite__rapport ») : le tableau de la semaine, les 50 campagnes qui ont le plus dépensé sur sept jours.
 */
export type CoupeDef = Readonly<{ conversion: MicrosDef; plafond: number }>;
/** Les limites dites, depuis les fichiers : la conversion par son nom (CONVERSIONS_MICROS). */
export function tableCoupesDites(applications: readonly FichierApplication[]): Readonly<Record<string, CoupeDef>> {
  return parCle(applications, "coupes_dites", (d, app, geste) => ({ conversion: conversionNommee(d.conversion, app, "coupes_dites", geste, "conversion"), plafond: d.plafond }));
}
export const COUPES_DITES: Readonly<Record<string, CoupeDef>> = tableCoupesDites(APPLICATIONS);
/** La limite dite d'un geste, pour l'application et l'outil de sa conversion seulement. */
export const coupeDe = (geste: string, application: string, outil: string): CoupeDef | undefined => {
  const d = Object.hasOwn(COUPES_DITES, geste) ? COUPES_DITES[geste] : undefined;
  return d && d.conversion.application === application && d.conversion.outil === outil ? d : undefined;
};
/** Le nombre de lignes d'une réponse, relue comme la conversion la relit (lignesDe) ; null si elle est refusée. */
export function nombreDeLignes(texte: string, def: MicrosDef): number | null {
  const x = objetExact(texte);
  const l = x === null ? null : lignesDe(x, def);
  return l === null ? null : l.length;
}

/**
 * Les clés qui font refuser la réponse d'une lecture (W9, correction de Julien du 11.12.2026), écrites dans le fichier de leur
 * application (atelier/gabarits/catalogue/_applications/<application>.json, « cles_refusees »), jamais dans la table des
 * gestes : pour un seul geste, une clé à la racine de la réponse qui dit qu'elle n'est pas ce que le geste lit. Le ticket
 * GitHub lu par son numéro est une demande de fusion quand la réponse porte « pull_request » : son commentaire déclencherait
 * des robots d'intégration ; l'étape de lecture échoue (src/titulaire/workflows.ts, refuserCles).
 */
export type ClesRefuseesDef = Readonly<{ application: string; outil: string; cles: readonly string[] }>;
export const CLES_REFUSEES: Readonly<Record<string, ClesRefuseesDef>> = parCle(APPLICATIONS, "cles_refusees", (d, application) => ({ application, ...d }));
/** Les clés refusées d'un geste, pour son application et son outil seulement. */
export const clesRefuseesDe = (geste: string, application: string, outil: string): readonly string[] | undefined => {
  const d = Object.hasOwn(CLES_REFUSEES, geste) ? CLES_REFUSEES[geste] : undefined;
  return d && d.application === application && d.outil === outil ? d.cles : undefined;
};

/**
 * Le lien qu'une réponse de lecture doit porter à sa racine (W9, relecture du 11.12.2026), écrit dans le fichier de son
 * application (atelier/gabarits/catalogue/_applications/<application>.json, « liens_exiges »), jamais dans la table des gestes :
 * pour un seul geste, la clé `cle`, dont la valeur est exactement le gabarit, chaque « {chemin} » remplacé par la valeur partie
 * à ce chemin de l'outil (tapée par le titulaire et contrôlée au pont), sans casse pour les chemins `sansCasse`, exacte pour les
 * autres. Le ticket GitHub lu est celui du compte, du dépôt et du numéro demandés, et c'est un ticket : une demande de fusion a
 * son lien en « /pull/ ». Une réponse sans ce lien à sa racine fait échouer l'étape de lecture (src/titulaire/workflows.ts,
 * refuserCles), comme une clé refusée (CLES_REFUSEES).
 *
 * La demande de fusion lue (W10) : celle du compte, du dépôt et du numéro demandés, et c'est une demande de fusion ; un
 * ticket a son lien en « /issues/ ». Le lien est gardé par la coupe de sa réponse (COUPES_REPONSE.github_pr).
 */
export type LienExigeDef = Readonly<{ application: string; outil: string; cle: string; gabarit: string; sansCasse: readonly string[] }>;
export const LIENS_EXIGES: Readonly<Record<string, LienExigeDef>> = parCle(APPLICATIONS, "liens_exiges", (d, application) => ({ application, ...d }));
/** Le lien exigé d'un geste, pour son application et son outil seulement. */
export const lienExigeDe = (geste: string, application: string, outil: string): LienExigeDef | undefined => {
  const d = Object.hasOwn(LIENS_EXIGES, geste) ? LIENS_EXIGES[geste] : undefined;
  return d && d.application === application && d.outil === outil ? d : undefined;
};
/** Un morceau du lien attendu : du texte, comparé exactement ou sans casse ASCII. */
export type MorceauLien = Readonly<{ texte: string; exact: boolean }>;
/** Les morceaux d'un gabarit : le texte écrit entre les « {chemin} », et les chemins. */
const morceauxDuGabarit = (g: string): { texte?: string; chemin?: string }[] =>
  g.split(/(\{[^{}]*\})/).filter((x) => x !== "").map((x) => (x.startsWith("{") && x.endsWith("}") ? { chemin: x.slice(1, -1) } : { texte: x }));
/**
 * Le lien attendu d'un appel : le gabarit, chaque chemin remplacé par la valeur qui part à ce chemin (une chaîne, ou un entier
 * sûr écrit en chiffres) ; null si l'une manque ou n'a pas cette forme.
 */
export function lienAttendu(def: LienExigeDef, args: Record<string, unknown>): MorceauLien[] | null {
  const l: MorceauLien[] = [];
  for (const m of morceauxDuGabarit(def.gabarit)) {
    if (m.texte !== undefined) {
      l.push({ texte: m.texte, exact: true });
      continue;
    }
    const v = m.chemin!.split(".").reduce<unknown>((o, k) => (objet(o) && Object.hasOwn(o, k) ? o[k] : undefined), args);
    const t = typeof v === "string" && v ? v : Number.isSafeInteger(v) && (v as number) >= 0 ? String(v) : null;
    if (t === null) return null;
    l.push({ texte: t, exact: !def.sansCasse.includes(m.chemin!) });
  }
  return l;
}
/** Seules les majuscules ASCII deviennent minuscules : « K » (U+212A) n'est jamais « k ». */
const minusculesAscii = (t: string): string => t.replace(/[A-Z]/g, (c) => c.toLowerCase());
/** Une valeur reçue qui est exactement le lien attendu, morceau par morceau, et rien de plus. */
export function lienConforme(v: unknown, morceaux: readonly MorceauLien[]): boolean {
  if (typeof v !== "string") return false;
  let i = 0;
  for (const m of morceaux) {
    const bout = v.slice(i, i + m.texte.length);
    if (m.exact ? bout !== m.texte : minusculesAscii(bout) !== minusculesAscii(m.texte)) return false;
    i += m.texte.length;
  }
  return i === v.length;
}

/**
 * Le commentaire rédigé d'un ticket (W9, correction de Julien du 11.12.2026), écrit dans le fichier de son application
 * (« commentaires_controles », S2c), jamais dans la table : pour un seul geste et un seul de ses champs, contrôlé par l'interprète avant la proposition (src/titulaire/workflows.ts, pont). Les
 * caractères invisibles en sont d'abord retirés (sansInvisibles), puis il est lu de trois façons (lecturesControle) et refusé,
 * l'étape en échec sans rien proposer, dès qu'une des trois lectures l'est (commentaireRefuse). Un contrôle fermé, par une
 * liste de signes permis (SIGNES_PERMIS, choix de Julien du 11.12.2026) : le commentaire est du texte simple, sans Markdown ni
 * HTML ; une commande, une mention, une référence, un lien ou tout autre signe hors liste est refusé, sauf ce que le
 * titulaire a tapé à l'identique (`mentions`, un champ de l'entrée du workflow, seulement s'il est de Etat.exacts : écrit
 * exactement dans sa demande) et le ticket commenté lui-même (`numero`, `compte`, `depot` : les chemins de l'outil qui le
 * désignent). Un refus à tort vaut mieux qu'un contournement.
 */
export type CommentaireDef = Readonly<{ application: string; outil: string; champ: string; mentions: string; numero: string; compte: string; depot: string }>;
/**
 * Les contrôles de commentaire que le code sait faire, chacun par son nom (S2c) : « texte_simple », le contrôle fermé de
 * commentaireRefuse.
 */
export const COMPORTEMENTS_COMMENTAIRE: readonly string[] = Object.freeze(["texte_simple"]);
unSeulComportement("COMPORTEMENTS_COMMENTAIRE", COMPORTEMENTS_COMMENTAIRE);
/**
 * Les commentaires contrôlés, depuis les fichiers (« commentaires_controles », S2c) : par geste, l'application du fichier et
 * le reste de sa définition, gelés ; le comportement choisi est vérifié, jamais gardé.
 */
export function tableCommentaires(applications: readonly FichierApplication[]): Readonly<Record<string, CommentaireDef>> {
  return parComportement(applications, "commentaires_controles", "comportement", COMPORTEMENTS_COMMENTAIRE, (d, application) => ({
    application, outil: d.outil, champ: d.champ, mentions: d.mentions, numero: d.numero, compte: d.compte, depot: d.depot,
  }));
}
export const COMMENTAIRES_CONTROLES: Readonly<Record<string, CommentaireDef>> = tableCommentaires(APPLICATIONS);
/** Le contrôle du commentaire d'un geste, pour son application et son outil seulement. */
export const commentaireDe = (geste: string, application: string, outil: string): CommentaireDef | undefined => {
  const d = Object.hasOwn(COMMENTAIRES_CONTROLES, geste) ? COMMENTAIRES_CONTROLES[geste] : undefined;
  return d && d.application === application && d.outil === outil ? d : undefined;
};
/**
 * Les caractères invisibles : les formats (\p{Cf}, dont les marques de sens d'écriture, les joints et les étiquettes), les
 * sélecteurs de variante (U+FE00 à U+FE0F, U+E0100 à U+E01EF) et ceux du mongol (U+180B à U+180F).
 */
const INVISIBLES = /[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u180B-\u180F]/gu;
export const sansInvisibles = (t: string): string => t.replace(INVISIBLES, "");
/**
 * Les fins de ligne d'une commande (W9, correction de Julien du 11.12.2026) : en plus de \n, \r, U+2028 et U+2029, que lit
 * le « ^ » de JavaScript, U+000B, U+000C, U+001C à U+001E et U+0085, ramenés à \n avant les trois motifs ci-dessous.
 */
const FINS_DE_LIGNE = /[\u000B\u000C\u001C-\u001E\u0085]/gu;
const enLignes = (t: string): string => t.replace(FINS_DE_LIGNE, "\n");
/**
 * Une ligne qui commence par « / », après ses blancs : la commande d'un robot (« /ok-to-test », « /merge »). Ses blancs
 * s'arrêtent à la fin de ligne.
 */
const COMMANDE_BARRE = /^[^\S\n\r\u2028\u2029]*\//mu;
/**
 * Un jeton qui commence par « / » suivi d'une lettre de toute écriture (\p{L} : « /éditer »), où qu'il soit dans la ligne
 * (W9, corrections de Julien du 11.12.2026) : après un blanc ou en début de texte, derrière des signes qui ne sont ni une lettre, ni un chiffre, ni « / »
 * (« (/close) », « "/close" », « « /close » », « –/close », « - /close »). « et/ou », « 1/2 » et « km/h » n'en sont pas.
 */
const COMMANDE_JETON = /(?:^|\s)[^\p{L}\p{N}\s/]*\/\p{L}/u;
/**
 * Une ligne de commande de bors (« bors r+ », « bors try ») : seulement ses commandes, jamais le mot seul. Ses blancs de tête
 * s'arrêtent à la fin de ligne ; ceux qui suivent « bors » peuvent la passer.
 */
const COMMANDE_BORS = /^[^\S\n\r\u2028\u2029]*bors\s+(?:r[+=-]|try-?|merge-?|retry|delegate[+=-]|d[+=-]|ping|cancel|p=|treeclosed|single\s)/imu;
const commande = (t: string): boolean => [COMMANDE_BARRE, COMMANDE_JETON, COMMANDE_BORS].some((m) => m.test(enLignes(t)));
/**
 * Les entités HTML qui écriraient un signe dans le commentaire rendu (W9, relecture du 11.12.2026) : numériques, décimales ou
 * hexadécimales, et nommées, « &commat; » (@), « &num; » (#), « &sol; » (/) et « &period; » (le point de « github.com »),
 * chacune avec son point-virgule, comme le rendu les lit ; sans casse. Sans point-virgule, ou une autre entité nommée, elle
 * reste écrite telle quelle, et son « & » la fait refuser. Un point de code hors d'Unicode reste écrit tel quel.
 */
const ENTITES = /&#(?:x([0-9a-f]{1,6})|(\d{1,7}));|&(commat|num|sol|period);/giu;
const NOMMEES: Readonly<Record<string, string>> = Object.freeze({ commat: "@", num: "#", sol: "/", period: "." });
const sansEntites = (t: string): string =>
  t.replace(ENTITES, (x, hex: string | undefined, dec: string | undefined, nom: string | undefined) => {
    if (nom !== undefined) return NOMMEES[nom.toLowerCase()];
    const n = hex !== undefined ? parseInt(hex, 16) : Number(dec);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : x;
  });
/**
 * La seconde lecture d'un commentaire (W9) : en NFKC (« ＠ » devient « @ »), ses entités décodées une fois, comme au rendu,
 * puis de nouveau en NFKC (« &#xFF20; »), sans invisibles. Le commentaire proposé, lui, n'est pas réécrit.
 */
export const texteControle = (t: string): string => sansInvisibles(enForme(sansEntites(enForme(t, "NFKC")), "NFKC"));
/**
 * Les trois lectures d'un texte (W9, corrections de Julien du 11.12.2026) : ses entités décodées sans NFKC (« ™@x » reste
 * « ™@x », là où NFKC écrit « TM@x ») ; texteControle ; et le texte tel qu'il part, ni décodé ni en NFKC, où chaque « & »
 * d'une entité reste écrit, hors liste (« #1&#8203;2 » n'est jamais « #12 », « &num;12 » jamais un texte simple). Sans
 * invisibles toutes les trois.
 */
export const lecturesControle = (t: string): readonly [string, string, string] => [sansInvisibles(sansEntites(t)), texteControle(t), sansInvisibles(t)];
/**
 * Les signes permis dans un jeton (W9, choix de Julien du 11.12.2026) : le commentaire est du texte simple, lu par une liste
 * de signes permis et non plus de formes interdites. Les lettres (\p{L}) et les chiffres (\p{N}) de toute écriture ; la
 * ponctuation du texte courant, « . , ; : ! ? » et les points de suspension, l'apostrophe droite et typographique (U+2019),
 * les guillemets droits, français et anglais (U+201C, U+201D, U+2018), les parenthèses, le trait d'union, le demi-cadratin
 * et le cadratin (U+2014), « / », « + », « € », « % », « ° », le point médian (U+00B7), « ¿ » et « ¡ » ; la NFKC n'en
 * réécrit qu'un, « … », en « ... », permis. Rien d'autre : ni « < > [ ] \ ` @ # & * _ ~ | { } $ = ^ », qui écrivent du Markdown, du HTML, une mention ou une
 * référence, ni les marques combinantes (\p{M}), ni aucun autre symbole ou ponctuation, pleine chasse comprise. Les blancs
 * permis séparent les jetons (BLANCS).
 */
const SIGNES_PERMIS = /^[\p{L}\p{N}.,;:!?…'’‘"“”«»()\-–—/+€%°·¿¡]*$/u;
/**
 * Les blancs permis : l'espace, l'espace insécable (U+00A0), la fine insécable (U+202F) et la fin de ligne, \n ou \r\n. Une
 * tabulation, un \r seul ou un autre séparateur reste dans son jeton, refusé par SIGNES_PERMIS.
 */
const BLANCS = /(?: |\u00a0|\u202f|\r\n|\n)+/u;
/**
 * Ce que les signes permis écrivent encore et que le contrôle refuse : « :// », « www. » sans casse, « % » suivi de deux
 * signes hexadécimaux (un « %41 » décodé dans un lien), « GH- » suivi d'un chiffre sans casse en début de mot (ni une
 * lettre ni un chiffre ASCII devant : « high-5 » passe), un nom github.com ou d'un de ses sous-domaines ; et un SHA nu
 * (SHA) : 7 à 40 signes hexadécimaux, entre deux signes qui ne sont ni une lettre ni un chiffre ASCII, même tout en
 * chiffres ou tout en lettres (« 1234567 », « deadbeef » ; « 2024 », « 123456 » et « décade » n'en sont pas).
 */
const ECRITURE_REFUSEE = /:\/\/|www\.|%[0-9a-f]{2}|(?<![A-Za-z0-9])GH-[0-9]|(?<![A-Za-z0-9-])github\.com(?![A-Za-z0-9])/iu;
const SHA = /(?<![A-Za-z0-9])[0-9a-f]{7,40}(?![A-Za-z0-9])/iu;
/**
 * Un jeton : `brut`, la suite de signes entre deux blancs permis ; `j`, la même sans sa ponctuation de fin de phrase (. , ! ?) ;
 * `debut` et `fin`, sa place dans le texte lu. Les mêmes jetons que le texte coupé par BLANCS.
 */
type Jeton = Readonly<{ brut: string; j: string; debut: number; fin: number }>;
const JETON = /(?:(?! |\u00a0|\u202f|\r\n|\n)[\s\S])+/gu;
const jetons = (t: string): Jeton[] =>
  [...t.matchAll(JETON)].map((m) => ({ brut: m[0], j: m[0].replace(/[.,!?]+$/u, ""), debut: m.index, fin: m.index + m[0].length }));
/** Le motif du refus d'un jeton, ou null s'il passe : « mention » s'il porte un « @ », en NFKC aussi (« ＠ »), sinon « reference ». */
const motifJeton = (brut: string): "reference" | "mention" | null =>
  SIGNES_PERMIS.test(brut) && !ECRITURE_REFUSEE.test(brut) && !SHA.test(brut) ? null : enForme(brut, "NFKC").includes("@") ? "mention" : "reference";
/** Le ticket commenté : le compte, le dépôt et le numéro qui partent dans l'appel. */
export type TicketCommente = Readonly<{ compte: string; depot: string; numero: number }>;
/** « #<n> », précédé ou non de « compte/dépôt » (aux formes proprietaires_github et depots_github), sans lettre ni chiffre ASCII après. */
const REFERENCE = /(?:([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+))?#(\d+)(?![A-Za-z0-9])/gu;
/**
 * Le jeton sans ses références au ticket commenté : chaque « #<n> » au numéro de ce ticket, nu (ni une lettre ni un chiffre
 * ASCII devant) ou collé à son « compte/dépôt » (sans casse ASCII), retiré ; toute autre référence reste, et le jeton est
 * refusé avec elle.
 */
const sansTicket = (brut: string, { compte, depot, numero }: TicketCommente): string =>
  brut.replace(REFERENCE, (x, paire: string | undefined, n: string, i: number) =>
    n === String(numero) && (paire ? minusculesAscii(paire) === minusculesAscii(`${compte}/${depot}`) : !/[A-Za-z0-9]/u.test(brut[i - 1] ?? "")) ? "" : x,
  );
/**
 * Un jeton refusé que le texte du titulaire permet : le même jeton entier dans la même lecture de ce texte, ses signes hors
 * liste compris (une adresse e-mail, un lien) ; seuls un point, une virgule, « ! » ou « ? » de fin de phrase peuvent
 * différer, jamais un « ) », un « ; » ou un « ]: » de plus, qui en changerait la lecture.
 */
const permisPar = (x: Jeton, siens: readonly Jeton[]): boolean => siens.some((y) => y.j === x.j);
/**
 * Un lien permis par le message (W9, correction de Julien du 11.12.2026) : un jeton qui porte « :// » ou « www. », sans casse,
 * tel qu'il est lu, ses entités décodées ou en NFKC. L'autolien du rendu ne s'arrête qu'aux blancs ASCII et à « < » : coupé
 * ici par une espace insécable ou fine, il s'allongerait de ce qui suit (« …/issues/7\u00a0/../../evil »). Il doit donc être
 * suivi d'une espace, d'une fin de ligne (\n ou \r\n) ou de la fin du texte (lienBienFini).
 */
const LIEN = /:\/\/|www\./iu;
const estLien = (x: Jeton): boolean => [x.brut, sansEntites(x.brut), enForme(x.brut, "NFKC"), texteControle(x.brut)].some((v) => LIEN.test(v));
const lienBienFini = (t: string, x: Jeton): boolean => x.fin === t.length || t[x.fin] === " " || t[x.fin] === "\n" || t.startsWith("\r\n", x.fin);
/**
 * La mention d'un robot (W9, correction de Julien du 11.12.2026) : un jeton qui commence par « @ », en tête de ligne (devant
 * lui, sur sa ligne, seulement des blancs et des marques de liste « - », « + », « * »), suivi d'un autre jeton sur la même
 * ligne (« @rustbot claim », « - @rustbot label ») : une commande, jamais permise. Seul sur sa ligne, ou dans la phrase
 * (« Merci @rustbot »), il reste une mention.
 */
const FIN_DE_LIGNE = /[\n\r\u2028\u2029\u000B\u000C\u001C-\u001E\u0085]/u;
const mentionDeRobot = (t: string, x: Jeton): boolean => {
  if (!x.brut.startsWith("@")) return false;
  const avant = t.slice(0, x.debut).split(FIN_DE_LIGNE).at(-1) ?? "";
  const apres = t.slice(x.fin).split(FIN_DE_LIGNE)[0] ?? "";
  return /^[\s\-+*]*$/u.test(avant) && apres.replace(/[ \u00a0\u202f]/gu, "") !== "";
};
/**
 * Le refus d'un commentaire déjà sans invisibles : « commande », « reference », « mention », ou null s'il passe. Chacune de
 * ses trois lectures (lecturesControle) est contrôlée : une commande, où qu'elle soit, le fait refuser ; puis chaque jeton
 * doit être fait de signes permis seulement (motifJeton). Un jeton refusé ne passe que s'il figure tel quel, comme jeton
 * entier, dans la même lecture du texte du titulaire (permisPar ; jamais une partie : « lea@exemple.fr » ne permet pas
 * « @exemple »), ou si, ses références au ticket commenté retirées (sansTicket), il est fait de signes permis seulement.
 * Sans texte du titulaire, seule la seconde exception reste. Permis par le texte du titulaire seulement, un jeton reste
 * refusé s'il est la mention d'un robot (mentionDeRobot, « commande ») ou un lien mal fini (lienBienFini, « reference »).
 */
export function commentaireRefuse(texte: string, titulaire: unknown, ticket?: TicketCommente): MotifCommentaire | null {
  const [d, n, b] = lecturesControle(texte);
  const [ld, ln, lb] = typeof titulaire === "string" ? lecturesControle(titulaire) : ["", "", ""];
  return refusDesLectures([n, d, b], [ln, ld, lb], ticket);
}
export type MotifCommentaire = "commande" | "reference" | "mention";
/**
 * Le contrôle de commentaireRefuse sur des lectures données, dans l'ordre, chacune avec la lecture du texte du titulaire au
 * même rang : exporté pour les essais, qui le font tourner sans l'une des lectures.
 */
export function refusDesLectures(lectures: readonly string[], siennes: readonly string[], ticket?: TicketCommente): MotifCommentaire | null {
  if (lectures.some(commande)) return "commande";
  for (const [k, lu] of lectures.entries()) {
    const siens = jetons(siennes[k] ?? "");
    for (const x of jetons(lu)) {
      const motif = motifJeton(x.brut);
      if (!motif || (ticket && !motifJeton(sansTicket(x.brut, ticket)))) continue;
      if (!permisPar(x, siens)) return motif;
      if (mentionDeRobot(lu, x)) return "commande";
      if (estLien(x) && !lienBienFini(lu, x)) return "reference";
    }
  }
  return null;
}

export type GenreGeste = "lire" | "engager";
export type Scalaire = string | number | boolean;
interface CorrespondanceFixe {
  /** Le nom de l'outil chez le serveur de l'application. */
  outil: string;
  /** Champ du geste → chemin dans l'entrée de l'outil (« VendorRef.value », « Line.0.Amount ») : seuls ceux-là passent. */
  champs: Record<string, string>;
  /** La version de la liste d'outils d'après laquelle la correspondance est écrite (relevé de W3) : une note, rien ne s'y règle. */
  version?: string;
  /** Les chemins de l'outil de texte libre (TEXTE_LIBRE_OUTIL), qu'un champ de texte libre du geste peut remplir. */
  libres?: string[];
  /** Chemin → valeur écrite par MEGGA, posée à chaque appel : jamais une adresse ni un lien. */
  constantes?: Record<string, Scalaire>;
  /**
   * Chemin → date calculée par MEGGA à chaque appel (lot N1, DATES_DE_MEGGA) : pour une lecture seulement, le nom d'une date
   * de la liste fermée, que le pont pose en AAAA-MM-JJ d'après l'horloge, au fuseau du titulaire (dateDeMegga). Comme une
   * constante, jamais tirée de l'entrée ni d'un contenu lu.
   */
  dates?: Record<string, DateDeMegga>;
  /** Les chemins qui reçoivent un entier écrit en chiffres (« 1234 » → 1234) : une autre chaîne fait échouer l'étape. */
  entiers?: string[];
  /**
   * Chemin → préfixe écrit par MEGGA (W5, « properties/ ») : le champ reçoit un numéro écrit en chiffres (au plus 20), posé
   * derrière le préfixe ; le numéro déjà préfixé passe tel quel ; toute autre chaîne fait échouer l'étape.
   */
  prefixes?: Record<string, string>;
  /**
   * Les cellules d'une ligne (W12, CELLULES) : champ du geste qui porte le nom d'une colonne → champ qui porte sa valeur. Pour
   * une application de CELLULES seulement ; le chemin de l'objet est écrit dans le code.
   */
  cellules?: Record<string, string>;
  /**
   * Une écriture d'un tableur par la lettre des colonnes (lot A8, GRILLES) : le champ du geste qui porte le nom de l'onglet, et,
   * pour une modification, celui qui porte le numéro de la ligne. Les paires viennent de « cellules », chaque nom de colonne une
   * lettre (LETTRE_COLONNE_GOOGLE) ; les chemins de l'outil sont écrits dans le fichier de l'application (« grilles »).
   */
  grille?: { onglet: string; ligne?: string };
  /** Chemin → identité du compte connecté (IDENTITES), lue par l'interprète au moment de l'appel. */
  identite?: Record<string, string>;
  /**
   * Les filtres de la réponse (FILTRES_REPONSE), chacun avec le champ du geste auquel la valeur doit être égale : pour une
   * adresse, un champ requis qui part vers l'outil ; pour un entier, un champ qui peut rester hors de l'appel.
   */
  filtres?: { nom: FiltreReponse; champ: string }[];
  /**
   * La coupe fermée de la réponse (W10, COUPES_REPONSE) : pour une lecture seulement, une coupe écrite pour cette application
   * et cet outil. Le pont la demande au relais, qui ne rend que les chemins qu'elle garde.
   */
  coupe?: CoupeReponse;
}
/**
 * Une correspondance, et ses formes fermées (FORMES_FERMEES) : pour chaque forme nommée, les chemins qui reçoivent un
 * identifiant tapé par le titulaire, de cette forme ; toute autre chaîne fait échouer l'étape. Un UUID est posé avec ses
 * tirets (uuidAvecTirets), les autres tels quels. Les noms des formes ne sont pas écrits ici : ceux des fichiers
 * d'applications (S2b, « identifiants »).
 */
export type Correspondance = CorrespondanceFixe & { [forme: FormeFermee]: string[] | undefined };
export interface Geste {
  genre: GenreGeste;
  entree: { type: "object"; properties: Record<string, { type: string }>; required?: string[] };
  /** Par nom court d'application (commun/specialistes.ts, agents.servicePermis). */
  applications: Record<string, Correspondance>;
  /**
   * Les champs du geste (hors texte libre) qu'une valeur lue peut remplir (W3, choix de Julien du 08.12.2026) : un montant, une
   * date, un nom. Seulement pour un geste « engager », dont l'action est alors toujours proposée, la valeur montrée dans
   * l'aperçu ; jamais un identifiant ni une adresse, ni de nom ni de chemin d'outil.
   */
  lus?: string[];
}

/**
 * Les identités du compte connecté qu'une correspondance peut poser (W3) : lues par l'interprète au moment de l'appel, par la
 * lecture nommée dans le fichier de son application (« identites », S2c ; dans le sas, comme toute lecture tierce), jamais
 * fournies par un modèle ni par un contenu lu. `valeur` rend la valeur à poser depuis la réponse de la lecture, ou null :
 * l'étape échoue.
 */
export interface Identite {
  application: string;
  outil: string;
  valeur: (reponse: unknown) => string | null;
}
/**
 * Les fonctions qui tirent une identité de la réponse de sa lecture, chacune par son nom (S2c) : « personne_linkedin »,
 * l'auteur d'une publication, la personne du compte connecté, « urn:li:person:<id> ».
 */
export const VALEURS_IDENTITE: Readonly<Record<string, Identite["valeur"]>> = Object.freeze({
  personne_linkedin: (r: unknown) => {
    const id = r && typeof r === "object" && !Array.isArray(r) && Object.hasOwn(r, "id") ? (r as { id: unknown }).id : undefined;
    return typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? `urn:li:person:${id}` : null;
  },
});
/**
 * L'application dont chaque fonction lit la réponse (relecture de S2c) : une fonction n'est choisie que par le fichier de son
 * application, jamais par un autre, qui poserait la valeur d'un compte chez un autre serveur.
 */
export const APPLICATION_DE_VALEUR: Readonly<Record<string, string>> = Object.freeze({ personne_linkedin: "linkedin" });
/**
 * Les identités, depuis les fichiers (« identites », S2c) : par nom, l'application du fichier, sa lecture et sa fonction
 * (VALEURS_IDENTITE). La table est gelée, chaque identité non, comme avant S2c (test/comportements-s2c.test.ts le fige).
 */
export function tableIdentites(applications: readonly FichierApplication[]): Readonly<Record<string, Identite>> {
  return parComportement(applications, "identites", "valeur", Object.keys(VALEURS_IDENTITE), (d, application, nom): Identite => {
    if (APPLICATION_DE_VALEUR[d.valeur] !== application)
      throw new ApplicationsInvalides(`${lieu(application, "identites", nom, "valeur")} : valeur « ${d.valeur} » d'une autre application`);
    return { application, outil: d.outil, valeur: VALEURS_IDENTITE[d.valeur] };
  }, false);
}
export const IDENTITES: Readonly<Record<string, Identite>> = tableIdentites(APPLICATIONS);

/**
 * Les lectures déclarées par MEGGA (W5, choix de Julien du 08.12.2026) : un outil du fournisseur de connexions que le sas
 * classerait « engager » faute d'un verbe de lecture dans son nom, et qu'un geste « lire » de la table appelle (vérifié au
 * chargement, plus bas). Par application, outil par outil. Le sas la lit (src/titulaire/tiers.ts, genreTiers) seulement pour
 * l'application nommée, pour un outil « lecture seule » sans marque destructive, et jamais pour un outil que le plancher retient.
 * Écrites dans le fichier de leur application (S2a, « lectures_declarees »).
 */
export const LECTURES_DECLAREES: Readonly<Record<string, readonly string[]>> = parApplication(APPLICATIONS, "lectures_declarees", (l) => l);
/**
 * Les lectures déclarées par MEGGA pour une application à clé (W8, choix de Julien du 11.12.2026) : le rapport des ventes de
 * WooCommerce, que le plancher retient parce que sa description nomme les remboursements qu'il compte. Une table à part :
 * une déclaration pour une application du fournisseur de connexions ne vaut jamais pour l'application à clé du même nom, ni
 * l'inverse. Le sas la lit (src/titulaire/tiers.ts, genreTiers) seulement pour le serveur « k-<application> », pour un outil
 * « lecture seule » sans marque destructive ; le plancher passe encore avant, sur le nom entier et sur la description, dont
 * seuls les remboursements énumérés parmi les totaux comptés sont retirés (sas-outils.ts, REMBOURSEMENTS_COMPTES).
 * Écrites dans le fichier de leur application (S2a, « lectures_declarees_cle »).
 */
export const LECTURES_DECLAREES_CLE: Readonly<Record<string, readonly string[]>> = parApplication(APPLICATIONS, "lectures_declarees_cle", (l) => l);
/**
 * Un outil déclaré pour cette application, dans la table du fournisseur ou, `cle`, dans celle des applications à clé : une
 * clé propre de la table, jamais une du prototype (« constructor »).
 */
export const lectureDeclaree = (application: string, outil: string, cle = false): boolean => {
  const t = cle ? LECTURES_DECLAREES_CLE : LECTURES_DECLAREES;
  return Object.hasOwn(t, application) && t[application].includes(outil);
};

/**
 * Les gestes qu'un workflow ne fait jamais sans le titulaire (choix de Julien du 08.12.2026) : une routine ne se voit jamais
 * offrir un workflow qui les appelle, et une demande où quelque chose a déjà été lu ne le lance pas. Publier au nom du compte
 * connecté : aucune publication programmée.
 */
export const GESTES_DU_TITULAIRE: readonly string[] = ["reseaux_sociaux__publier"];

export class GestesInvalides extends Error {}

/**
 * Les dates qu'une correspondance de lecture peut faire poser (lot N1, « dates ») : « hier », la veille du jour du titulaire
 * dans son fuseau (la date d'échéance la plus récente d'une facture en retard) ; « il_y_a_7_jours » (lot A3 du plan 29), le
 * même jour une semaine plus tôt (les tickets Freshservice modifiés depuis) ; « fin_du_mois_dernier » (vague W17 du plan 29),
 * le dernier jour du mois qui précède celui du titulaire (le bilan de la clôture). Une liste fermée : la table nomme, le code
 * calcule.
 */
export const DATES_DE_MEGGA = Object.freeze(["hier", "il_y_a_7_jours", "fin_du_mois_dernier"] as const);
export type DateDeMegga = (typeof DATES_DE_MEGGA)[number];
const JOUR_MS = 86_400_000;
/** Le nombre de jours que chaque date retire au jour du titulaire ; la fin du mois dernier les retire au premier du mois. */
const JOURS_AVANT: Readonly<Record<DateDeMegga, number>> = Object.freeze({ hier: 1, il_y_a_7_jours: 7, fin_du_mois_dernier: 1 });
/**
 * La date nommée, en AAAA-MM-JJ, à cet instant et dans ce fuseau : le jour du titulaire lu à l'horloge (ou, pour la fin du mois
 * dernier, le premier de son mois), puis les jours retirés par le calendrier (sans heure, aucun changement d'heure ne la
 * décale). Un nom hors de la liste ou un fuseau que le moteur refuse lève une erreur : rien n'est deviné.
 */
export function dateDeMegga(nom: string, fuseau: string, instant: number): string {
  if (!(DATES_DE_MEGGA as readonly string[]).includes(nom)) throw new Error("date inconnue");
  // Les morceaux un par un (formatToParts) : aucun motif de locale, qui peut changer d'une version d'ICU à l'autre.
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(instant));
  const morceau = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const jour = `${morceau("year")}-${morceau("month")}-${nom === "fin_du_mois_dernier" ? "01" : morceau("day")}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) throw new Error("date illisible");
  return new Date(Date.parse(`${jour}T00:00:00Z`) - JOURS_AVANT[nom as DateDeMegga] * JOUR_MS).toISOString().slice(0, 10);
}

/** Une famille ou un geste : des minuscules et des chiffres, séparés par un tiret bas (jamais deux). */
const MOT = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
/** Le nom court d'une application : comme une famille, ou l'identifiant d'un serveur du catalogue (« essai-oauth »). */
const APPLICATION = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;
/** Un champ du geste. */
const CHAMP = /^[a-z_][a-z0-9_]*$/;
/** Le nom d'un outil chez son serveur (tel que l'instance le garde, rien n'y est remplacé), et d'un de ses champs. */
const OUTIL = /^[A-Za-z0-9_-]+$/;
/**
 * Un chemin dans l'entrée d'un outil : des noms séparés par des points, un nombre (deux chiffres au plus) pour la place dans
 * une liste, jamais en tête ; CHEMIN_MAX segments au plus.
 */
const SEGMENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Sans zéro en tête : « 01 » et « 1 » ne désignent jamais deux chemins pour la même place. */
const INDICE = /^(0|[1-9]\d?)$/;
const CHEMIN_MAX = 5;
/**
 * Un nom de champ du geste qui dit un identifiant, une référence, un numéro, un code ou une adresse : jamais rempli par une
 * valeur lue, sauf vers une étiquette nommée (ETIQUETTES_LUES) de chaque application qui le reçoit.
 */
const NOM_IDENTIFIANT =
  /(^|_)(id|ids|identifiant|urn|courriel|adresse|email|mail|lien|url|compte|ticket|commande|contact|fournisseur|client|personne|auteur|destinataire|reference|numero|telephone|iban|code)$/;
/**
 * Un segment de chemin d'outil qui dit un identifiant, une référence, un compte, un code ou une adresse, en casse chameau
 * (« VendorRef », « PhoneNumber »), après un tiret bas, ou collé en minuscules (« vendorref », « associatedcompanyid ») : jamais
 * rempli par une valeur lue ni déclaré libre. Chaque segment compte, pas seulement le dernier.
 */
const CIBLE_IDENTIFIANT =
  /(Id|Ids|ID|Ref|Reference|Urn|Uri|Url|URL|Email|Mail|Address|Addr|Phone|Account|Iban|IBAN|Code|Identifier|Number|No|Num|Recipients|Key|Token|Link|Website|Domain|Username|Handle)$|(^|_)(id|ids|ref|reference|urn|uri|url|email|emails|mail|address|addr|from|to|cc|bcc|author|owner|recipient|recipients|phone|account|iban|code|identifier|number|no|num|key|token|link|website|domain|username|handle)$|[a-z](ref|id|ids)$/;
/**
 * Les seules cibles en « Number » qu'une valeur lue peut remplir : l'étiquette d'un document, montrée dans l'aperçu d'une
 * action toujours proposée (le numéro d'une facture reçue). Par application et par chemin exact ; choix de Julien du 08.12.2026.
 * Écrites dans le fichier de leur application (S2a, « etiquettes_lues »).
 */
const ETIQUETTES_LUES: Readonly<Record<string, readonly string[]>> = parApplication(APPLICATIONS, "etiquettes_lues", (l) => l);
const etiquette = (app: string, chemin: string) => Object.hasOwn(ETIQUETTES_LUES, app) && ETIQUETTES_LUES[app].includes(chemin);
/** Une constante : un scalaire, une chaîne courte sans adresse ni lien. */
const CONSTANTE_MAX = 300;
const INTERDITS = new Set(["__proto__", "prototype", "constructor"]);
const TYPES = new Set(["string", "number", "integer", "boolean"]);
const BORNES = { gestes: 200, applications: 50, champs: 20, nom: 40, outil: 100 };

const objet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const clesExactes = (o: Record<string, unknown>, requises: readonly string[], facultatives: readonly string[] = []) =>
  requises.every((k) => k in o) && Object.keys(o).every((k) => requises.includes(k) || facultatives.includes(k));
const forme = (v: unknown, re: RegExp, max: number): v is string => typeof v === "string" && v.length <= max && re.test(v) && !INTERDITS.has(v);
const chemin = (v: unknown): v is string => {
  if (typeof v !== "string" || v.length > BORNES.outil) return false;
  const s = v.split(".");
  return s.length <= CHEMIN_MAX && SEGMENT.test(s[0]) && s.every((x) => (SEGMENT.test(x) || INDICE.test(x)) && !INTERDITS.has(x));
};
const dernier = (c: string) => c.slice(c.lastIndexOf(".") + 1);
/** Deux chemins dont l'un contient l'autre (« a.b » et « a.b.c ») ou égaux : ils s'écraseraient. */
const sechevauchent = (a: string, b: string) => a === b || a.startsWith(`${b}.`) || b.startsWith(`${a}.`);
/** Un dictionnaire sans prototype. */
const vide = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;
/** Les mêmes constantes : les mêmes chemins, chacun à la même valeur. */
const memesConstantes = (a: Readonly<Record<string, Scalaire>>, b: Readonly<Record<string, Scalaire>>): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => Object.hasOwn(a, k) && a[k] === v);

/** Un geste de la table, vérifié ; `nom` est « <famille>__<geste> », la famille connue de _familles.yaml. */
export function lireGeste(nom: string, x: unknown, familles: Record<string, string[]> = definition().familles): Geste {
  const refus = (m: string): never => {
    throw new GestesInvalides(`${nom} : ${m}`);
  };
  const [famille, geste, ...reste] = nom.split("__");
  if (reste.length || !forme(famille, MOT, BORNES.nom) || !forme(geste, MOT, BORNES.nom)) refus("nom invalide");
  if (!Object.hasOwn(familles, famille)) refus(`famille « ${famille} » inconnue`);
  if (!objet(x) || !clesExactes(x, ["genre", "entree", "applications"], ["lus"])) return refus("champs invalides");
  if (x.genre !== "lire" && x.genre !== "engager") refus("genre invalide");

  const ent = x.entree;
  if (!objet(ent) || !clesExactes(ent, ["type", "properties"], ["required"]) || ent.type !== "object" || !objet(ent.properties)) return refus("entrée invalide");
  const champs = Object.keys(ent.properties);
  if (champs.length > BORNES.champs) refus("entrée invalide");
  const properties = vide<{ type: string }>();
  for (const k of champs) {
    const p = (ent.properties as Record<string, unknown>)[k];
    // « application » choisit l'application : jamais un champ du geste.
    if (!forme(k, CHAMP, BORNES.nom) || k === CHAMP_APPLICATION) refus(`champ « ${k} » invalide`);
    if (!objet(p) || !clesExactes(p, ["type"]) || !TYPES.has(String(p.type))) refus(`champ « ${k} » invalide`);
    properties[k] = { type: String((p as { type: string }).type) };
  }
  const requis = ent.required;
  if (requis !== undefined && (!Array.isArray(requis) || requis.some((k) => typeof k !== "string" || !champs.includes(k)) || new Set(requis).size !== requis.length)) refus("entrée invalide");

  // Les champs qu'une valeur lue peut remplir (W3) : un geste « engager » seulement, toujours proposé ; ni texte libre (déjà
  // permis), ni identifiant, ni adresse.
  const lus = x.lus;
  if (lus !== undefined) {
    if (x.genre !== "engager" || !Array.isArray(lus) || !lus.length || new Set(lus).size !== lus.length) refus("lus invalides");
    for (const k of lus as unknown[]) {
      if (typeof k !== "string" || !Object.hasOwn(properties, k) || TEXTE_LIBRE.includes(k) || properties[k].type === "boolean")
        refus(`lu « ${String(k)} » invalide`);
    }
  }
  const lusGeste = (lus as string[] | undefined) ?? [];

  const apps = x.applications;
  if (!objet(apps) || !Object.keys(apps).length || Object.keys(apps).length > BORNES.applications) return refus("applications invalides");
  const applications = vide<Correspondance>();
  for (const [app, c] of Object.entries(apps)) {
    if (!forme(app, APPLICATION, BORNES.nom)) refus(`application « ${app} » invalide`);
    if (!objet(c) || !clesExactes(c, CLES_REQUISES, [...CLES_FACULTATIVES, ...NOMS_FORMES]) || !forme(c.outil, OUTIL, BORNES.outil) || !objet(c.champs))
      return refus(`${app} : correspondance invalide`);
    if (c.version !== undefined && !forme(c.version, /^[A-Za-z0-9_.-]+$/, BORNES.nom)) refus(`${app} : version invalide`);
    /** Tous les chemins posés par la correspondance : aucun ne contient un autre, rien ne s'écrase. */
    const cibles: string[] = [];
    const poser = (ch: unknown, quoi: string): string => {
      if (!chemin(ch) || cibles.some((y) => sechevauchent(y, ch))) refus(`${app} : ${quoi} « ${String(ch)} » invalide`);
      cibles.push(ch as string);
      return ch as string;
    };
    const vers = vide<string>();
    for (const [de, a] of Object.entries(c.champs)) {
      if (!champs.includes(de)) refus(`${app} : champ « ${de} » invalide`);
      vers[de] = poser(a, "champ");
    }
    const libres = c.libres;
    if (libres !== undefined && (!Array.isArray(libres) || !libres.length || new Set(libres).size !== libres.length)) refus(`${app} : libres invalides`);
    for (const l of (libres as unknown[] | undefined) ?? [])
      if (typeof l !== "string" || !Object.values(vers).includes(l) || !librePour(app, dernier(l)) || l.split(".").some((seg) => CIBLE_IDENTIFIANT.test(seg)))
        refus(`${app} : libre « ${String(l)} » invalide`);
    const libresOutil = (libres as string[] | undefined) ?? [];
    for (const [de, a] of Object.entries(vers)) {
      // Un champ de texte libre (qu'un contenu lu peut remplir) ne passe qu'à un champ de texte libre : celui d'un outil du
      // clone (TEXTE_LIBRE) ou un chemin déclaré « libres » de cet outil.
      if (TEXTE_LIBRE.includes(de) && !TEXTE_LIBRE.includes(a) && !libresOutil.includes(a)) refus(`${app} : texte libre « ${de} » vers « ${a} »`);
      // Un champ déclaré « libres » ne reçoit qu'un champ de texte libre du geste : rien d'autre ne s'y glisse.
      if (libresOutil.includes(a) && !TEXTE_LIBRE.includes(de)) refus(`${app} : « ${a} » libre reçoit « ${de} »`);
      // Une valeur lue n'atteint jamais un identifiant, une référence ni une adresse de l'outil.
      if (lusGeste.includes(de) && !etiquette(app, a) && a.split(".").some((seg) => CIBLE_IDENTIFIANT.test(seg))) refus(`${app} : lu « ${de} » vers « ${a} »`);
      // Un nom qui dit un identifiant ou un numéro (« numero ») : lu seulement vers une étiquette nommée de cette application.
      if (lusGeste.includes(de) && NOM_IDENTIFIANT.test(de) && !etiquette(app, a)) refus(`${app} : lu « ${de} » vers « ${a} »`);
    }
    const entiers = c.entiers;
    if (entiers !== undefined && (!Array.isArray(entiers) || !entiers.length || new Set(entiers).size !== entiers.length)) refus(`${app} : entiers invalides`);
    for (const ch of (entiers as unknown[] | undefined) ?? []) {
      const de = Object.keys(vers).find((k) => vers[k] === ch);
      // Une chaîne de chiffres du geste, jamais un texte libre ni une valeur lue : un identifiant écrit en chiffres.
      if (!de || properties[de].type !== "string" || TEXTE_LIBRE.includes(de) || lusGeste.includes(de)) refus(`${app} : entier « ${String(ch)} » invalide`);
    }
    const prefixes = vide<string>();
    if (c.prefixes !== undefined) {
      if (!objet(c.prefixes) || !Object.keys(c.prefixes).length) refus(`${app} : préfixes invalides`);
      for (const [ch, pre] of Object.entries(c.prefixes as Record<string, unknown>)) {
        const de = Object.keys(vers).find((k) => vers[k] === ch);
        // Un numéro du geste, ni texte libre, ni valeur lue, ni entier ; un préfixe de lettres suivi d'une barre oblique.
        if (!de || properties[de].type !== "string" || TEXTE_LIBRE.includes(de) || lusGeste.includes(de) || ((entiers as unknown[] | undefined) ?? []).includes(ch))
          refus(`${app} : préfixe « ${ch} » invalide`);
        if (typeof pre !== "string" || !PREFIXE.test(pre)) refus(`${app} : préfixe « ${ch} » invalide`);
        prefixes[ch] = pre as string;
      }
    }
    // Les identifiants de forme fermée (W6, W7) : FORMES_FERMEES, une seule forme par chemin.
    const formes: string[] = [];
    const formeFermee = (liste: unknown, nom: string) => {
      if (liste !== undefined && (!Array.isArray(liste) || !liste.length || new Set(liste).size !== liste.length)) refus(`${app} : ${nom} invalides`);
      for (const ch of (liste as unknown[] | undefined) ?? []) {
        const de = Object.keys(vers).find((k) => vers[k] === ch);
        // Un identifiant du geste, ni texte libre, ni valeur lue, ni entier, ni préfixé, ni d'une autre forme : une chaîne que
        // le titulaire a tapée.
        if (
          !de || properties[de].type !== "string" || TEXTE_LIBRE.includes(de) || lusGeste.includes(de) || ((entiers as unknown[] | undefined) ?? []).includes(ch) ||
          Object.hasOwn(prefixes, ch as string) || formes.includes(ch as string)
        )
          refus(`${app} : ${nom} « ${String(ch)} » invalide`);
        formes.push(ch as string);
      }
    };
    for (const f of NOMS_FORMES) formeFermee(c[f], f);
    // Une propriété Search Console compte comme un lien donné par le titulaire (src/titulaire/moteur.ts, liensDonnes) : pour
    // une lecture seulement, jamais pour un geste qui engage. Lue par sa forme nommée (formeDeLien), quel que soit son nom.
    // Lot A8 (choix de Julien du 17.12.2026) : l'adresse d'un classeur Google aussi dans un geste qui engage (ADRESSES_ECRITES),
    // proposé, dont le « oui » rebâtit la paire (src/titulaire/tiers.ts, extraitsAuOui) ; jamais celle d'un document, et
    // seulement vers un outil qui a une grille (grilleDe) : jamais une lecture de Sheets mise dans un geste qui engage.
    const ecritParGrille = x.genre === "engager" && typeof c.outil === "string" && !!grilleDe(app, c.outil);
    const adresseEcrite = (forme: string | undefined) => ecritParGrille && formeAdresseGoogle(forme) && ADRESSES_ECRITES.has(forme);
    for (const f of NOMS_FORMES)
      if (c[f] !== undefined && formeDeLien(f) && x.genre !== "lire" && !adresseEcrite(nomDeForme(f))) refus(`${app} : ${f} hors d'une lecture`);
    // Un champ de l'outil fermé à une adresse Google (bloc G, extractionsDe) : posé seulement par une lecture, et seulement à la
    // même forme d'adresse, dont le pont extrait l'identifiant.
    for (const [ch, forme] of Object.entries(extractionsDe(app, c.outil as string)))
      if ((x.genre !== "lire" && !adresseEcrite(forme)) || !NOMS_FORMES.some((f) => nomDeForme(f) === forme && ((c[f] as unknown[] | undefined) ?? []).includes(ch))) refus(`${app} : adresse « ${ch} » sans sa forme`);
    const constantes = vide<Scalaire>();
    if (c.constantes !== undefined) {
      if (!objet(c.constantes) || !Object.keys(c.constantes).length || Object.keys(c.constantes).length > BORNES.champs) refus(`${app} : constantes invalides`);
      for (const [ch, v] of Object.entries(c.constantes as Record<string, unknown>)) {
        const ok =
          (typeof v === "string" && v.length <= CONSTANTE_MAX && !v.includes("@") && !v.includes("://")) ||
          (typeof v === "number" && Number.isFinite(v)) ||
          typeof v === "boolean";
        if (!ok) refus(`${app} : constante « ${ch} » invalide`);
        constantes[poser(ch, "constante")] = v as Scalaire;
      }
    }
    // Les dates calculées par MEGGA (lot N1) : pour une lecture seulement, chacune un nom de la liste fermée, à un chemin
    // qu'aucun autre ne recouvre.
    const dates = vide<DateDeMegga>();
    if (c.dates !== undefined) {
      if (x.genre !== "lire" || !objet(c.dates) || !Object.keys(c.dates).length || Object.keys(c.dates).length > BORNES.champs) refus(`${app} : dates invalides`);
      for (const [ch, n] of Object.entries(c.dates as Record<string, unknown>)) {
        if (typeof n !== "string" || !(DATES_DE_MEGGA as readonly string[]).includes(n)) refus(`${app} : date « ${ch} » invalide`);
        dates[poser(ch, "date")] = n as DateDeMegga;
      }
    }
    const identite = vide<string>();
    if (c.identite !== undefined) {
      if (!objet(c.identite) || !Object.keys(c.identite).length) refus(`${app} : identité invalide`);
      for (const [ch, n] of Object.entries(c.identite as Record<string, unknown>)) {
        // Une identité de cette application seulement : celle d'une autre serait lue chez un autre serveur.
        if (typeof n !== "string" || !Object.hasOwn(IDENTITES, n) || IDENTITES[n].application !== app) refus(`${app} : identité « ${String(n)} » inconnue`);
        identite[poser(ch, "identité")] = n as string;
      }
    }
    // Les filtres de la réponse : pour une lecture seulement, chacun de la liste fermée, écrit pour cette application et cet
    // outil, une fois ; sur un champ du geste en chaîne, ni texte libre ni valeur lue. Une adresse : un champ requis qui part
    // vers l'outil (sa recherche). Un entier : un champ facultatif, que le pont exige pour l'appel.
    const filtres: NonNullable<Correspondance["filtres"]> = [];
    if (c.filtres !== undefined) {
      if (x.genre !== "lire" || !Array.isArray(c.filtres) || !c.filtres.length) refus(`${app} : filtres invalides`);
      for (const f of c.filtres as unknown[]) {
        const def = objet(f) && clesExactes(f, ["nom", "champ"]) && typeof f.nom === "string" && Object.hasOwn(FILTRES_REPONSE, f.nom) ? FILTRES_REPONSE[f.nom as FiltreReponse] : undefined;
        const champ = objet(f) ? f.champ : undefined;
        const requisGeste = ((requis as string[] | undefined) ?? []).includes(champ as string);
        if (
          !def || def.application !== app || def.outil !== c.outil || filtres.some((y) => y.nom === (f as { nom: string }).nom) ||
          typeof champ !== "string" || !Object.hasOwn(properties, champ) || properties[champ].type !== "string" || TEXTE_LIBRE.includes(champ) || lusGeste.includes(champ) ||
          (def.comparaison === "adresse" ? !Object.hasOwn(vers, champ) || !requisGeste : Object.hasOwn(vers, champ) || requisGeste)
        )
          refus(`${app} : filtre invalide`);
        filtres.push({ nom: (f as { nom: FiltreReponse }).nom, champ: champ as string });
      }
    }
    // La coupe fermée de la réponse (W10) : pour une lecture seulement, une coupe de la liste fermée, écrite pour cette
    // application et cet outil ; jamais une autre, que le relais refuserait de toute façon.
    if (c.coupe !== undefined) {
      const def = typeof c.coupe === "string" && Object.hasOwn(COUPES_REPONSE, c.coupe) ? (COUPES_REPONSE as Readonly<Record<string, CoupeReponseDef>>)[c.coupe] : undefined;
      if (x.genre !== "lire" || !def || def.application !== app || def.outil !== c.outil) refus(`${app} : coupe invalide`);
      // Sa voie (lot N1) : une coupe d'application à clé seulement pour une correspondance sans version d'une application à
      // clé. L'instance et le relais refusent aussi, à l'appel, une coupe qui n'est pas de la voie empruntée.
      if (def!.cle === true && (!applicationCle(app) || c.version !== undefined)) refus(`${app} : coupe d'une autre voie`);
      // Et l'inverse (relecture de N1) : une correspondance sans version d'une application à clé ne nomme qu'une coupe à clé.
      if (def!.cle !== true && applicationCle(app) && c.version === undefined) refus(`${app} : coupe d'une autre voie`);
    }
    // Une application du bouton réservée aux workflows (« reservee_aux_workflows ») : chaque correspondance porte sa coupe ; sans
    // elle, l'instance et le relais refuseraient l'appel à l'exécution.
    if (applicationDesWorkflows(app) && c.coupe === undefined) refus(`${app} : application réservée aux workflows sans coupe`);
    // Les cellules d'une ligne (W12, CELLULES) : pour une application de la liste seulement. Chaque paire, deux champs du geste
    // en chaîne, chacun une seule fois, ni repris par « champs », ni texte libre, ni valeur lue ; CELLULES_MAX paires au plus.
    // W15 : aussi la modification et la recherche d'une application de CELLULES, et une écriture contrôlée en « cellules »
    // (usageCellules) ; jamais une lecture hors de la recherche.
    const regle = cellulesDe(app);
    const usage = typeof c.outil === "string" ? usageCellules(app, c.outil, typeof c.coupe === "string" ? c.coupe : undefined) : undefined;
    const cellules = vide<string>();
    if (c.cellules !== undefined) {
      if (!usage || (x.genre === "lire") !== !!usage.formule || !objet(c.cellules) || !Object.keys(c.cellules).length || Object.keys(c.cellules).length > CELLULES_MAX)
        refus(`${app} : cellules invalides`);
      const pris = new Set<string>();
      for (const [colonne, valeur] of Object.entries(c.cellules as Record<string, unknown>)) {
        if (valeur === colonne) refus(`${app} : cellule « ${colonne} » invalide`);
        for (const k of [colonne, valeur])
          if (typeof k !== "string" || !Object.hasOwn(properties, k) || properties[k].type !== "string" || Object.hasOwn(vers, k) || TEXTE_LIBRE.includes(k) || lusGeste.includes(k) || pris.has(k))
            refus(`${app} : cellule « ${String(k)} » invalide`);
        pris.add(colonne);
        pris.add(valeur as string);
        cellules[colonne] = valeur as string;
      }
      poser(usage!.chemin, "cellules");
    }
    // Une application de CELLULES est fermée. Une écriture : son seul outil, ses cellules, et ses seuls chemins, chacun à sa
    // forme fermée ; rien d'autre (ni constante, ni texte libre, ni entier, ni préfixe, ni identité, ni coupe). Une lecture
    // (W13) : la sienne seulement, si elle en a une ; son outil, sa coupe, les mêmes chemins à leurs formes, et exactement ses
    // constantes ; ni cellules, ni filtre, ni rien d'autre.
    // W15 : sa modification (son outil, ses cellules, ses formes, l'identifiant de la ligne compris) est une écriture comme la
    // création ; sa recherche, une lecture à une seule paire, avec sa coupe et ses constantes exactes, sans rien d'autre.
    if (regle) {
      const chemins = Object.values(vers);
      const formesExactes = (formes: Readonly<Record<string, FormeFermee>>) => {
        const attendus = Object.keys(formes);
        return chemins.length === attendus.length && attendus.every((ch) => chemins.includes(ch) && formeDe(c as unknown as Correspondance, ch) === formes[ch]);
      };
      const autres = !!libresOutil.length || entiers !== undefined || !!Object.keys(prefixes).length || !!Object.keys(identite).length || !!filtres.length || !!Object.keys(dates).length;
      const lecture = regle.lecture;
      const recherche = regle.recherche;
      if (x.genre === "engager") {
        if (!usage || usage.formule || !Object.keys(cellules).length || !formesExactes(usage.formes!) || autres || Object.keys(constantes).length || c.coupe !== undefined)
          refus(`${app} : écriture hors des cellules`);
      } else if (usage?.formule) {
        if (!recherche || Object.keys(cellules).length !== 1 || !formesExactes(regle.formes) || autres || !memesConstantes(constantes, recherche.constantes))
          refus(`${app} : recherche hors de la sienne`);
      } else if (!lecture || c.outil !== lecture.outil || c.coupe !== lecture.coupe || Object.keys(cellules).length || !formesExactes(regle.formes) || autres || !memesConstantes(constantes, lecture.constantes))
        refus(`${app} : lecture hors de la sienne`);
    }
    const champsCellules = [...Object.keys(cellules), ...Object.values(cellules)];
    // Une grille (lot A8, GRILLES) : pour un outil de la table seulement, et tout outil de la table en a une. Une écriture, ses
    // cellules (les lettres et leurs valeurs, plus haut), le champ de l'onglet et, pour une modification, celui de la ligne,
    // chacun un champ du geste en chaîne, une seule fois, ni repris par « champs » ni par les cellules, ni texte libre, ni valeur
    // lue ; ses champs, seulement des identifiants de forme fermée (l'adresse du classeur) ; exactement les constantes de son
    // fichier ; rien d'autre (ni texte libre, ni entier, ni préfixe, ni identité, ni filtre, ni date, ni coupe).
    const grille = typeof c.outil === "string" ? grilleDe(app, c.outil) : undefined;
    const champsGrille: string[] = [];
    if (c.grille !== undefined || grille) {
      const g = c.grille;
      const attendues = grille?.genre === "modification" ? ["onglet", "ligne"] : ["onglet"];
      const autres = !!libresOutil.length || entiers !== undefined || !!Object.keys(prefixes).length || !!Object.keys(identite).length || !!filtres.length || !!Object.keys(dates).length;
      if (
        !grille || x.genre !== "engager" || !objet(g) || !clesExactes(g, attendues) || !Object.keys(cellules).length || autres || c.coupe !== undefined ||
        !memesConstantes(constantes, grille.constantes) || Object.values(vers).some((ch) => !NOMS_FORMES.some((f) => ((c[f] as unknown[] | undefined) ?? []).includes(ch)))
      )
        refus(`${app} : grille invalide`);
      for (const k of attendues) {
        const de = (g as Record<string, unknown>)[k];
        if (
          typeof de !== "string" || !Object.hasOwn(properties, de) || properties[de].type !== "string" || Object.hasOwn(vers, de) || champsCellules.includes(de) ||
          TEXTE_LIBRE.includes(de) || lusGeste.includes(de) || champsGrille.includes(de)
        )
          refus(`${app} : grille « ${k} » invalide`);
        champsGrille.push(de as string);
      }
      if (grille!.genre === "ajout") poser(grille!.plage, "grille");
    }
    // Un champ requis du geste part toujours : chaque application le reçoit, par « champs », par ses cellules ou par sa grille.
    for (const k of (requis as string[] | undefined) ?? []) if (!Object.hasOwn(vers, k) && !champsCellules.includes(k) && !champsGrille.includes(k)) refus(`${app} : champ requis « ${k} » sans correspondance`);
    // Une action exclue de l'offre d'une application à clé (ApplicationCle.actionsExclues) : le Worker ne la fait jamais.
    const appCle = applicationCle(app);
    if ((appCle?.actionsExclues ?? []).includes(c.outil as string)) refus(`${app} : outil « ${c.outil} » exclu de l'offre`);
    // Un champ exclu de l'offre d'une application à clé (ApplicationCle.champsExclus), par tout chemin posé (champ, constante,
    // identité, cellules) : le Worker refuse l'appel qui le porte.
    const exclus = appCle ? champsExclusDe(appCle, c.outil as string) : [];
    for (const ch of cibles) if (exclus.includes(ch.split(".")[0])) refus(`${app} : champ « ${ch} » exclu de l'offre`);
    // Les écritures contrôlées (W11, commun/ecritures.ts). Dans une application de la table, une lecture n'appelle jamais un
    // outil de la table ni une action de sa liste sans texte : le genre « lire » de la table ne fait rien proposer. Un texte
    // libre n'y va qu'à un texte que la table convertit, et un texte converti n'y reçoit qu'un texte libre ou une valeur lue
    // du geste vers un champ de la liste fermée (« lus », luControlePermis : le prénom et le nom d'une personne créée, P1,
    // décision de Julien du 13.12.2026), convertis et relus au sas
    // comme tout texte contrôlé : ni un champ tapé, ni une constante. Sous un champ converti, une valeur fermée (l'adresse et
    // le rôle d'un destinataire) reçoit un champ tapé ou une constante à sa forme, jamais un texte libre. Chaque application de
    // la table est fermée pour les gestes : une écriture n'y appelle qu'un outil de la table, qu'elle déclare ou non une liste
    // sans texte (ApplicationCle.actionsSansTexte ; le Worker, l'instance et le sas y laissent en plus passer les actions de
    // cette liste, actionPermise). Une application ajoutée à la table n'ouvre donc aucune autre écriture à un geste.
    if (Object.hasOwn(ECRITURES_CONTROLEES, app)) {
      const outil = c.outil as string;
      const controles = champsControles(app, outil);
      const sansTexte = applicationCle(app)?.actionsSansTexte ?? [];
      if (x.genre === "engager" && !controles) refus(`${app} : écriture hors des écritures contrôlées`);
      if (x.genre === "lire" && (controles || sansTexte.includes(outil))) refus(`${app} : lecture vers l'écriture « ${outil} »`);
      for (const l of libresOutil) if (cheminControle(app, outil, l)?.genre !== "texte") refus(`${app} : libre « ${l} » hors des écritures contrôlées`);
      // Une valeur lue ne remplit qu'un champ de la liste fermée (luControlePermis : le prénom et le nom d'une personne créée).
      const lusVers = Object.entries(vers)
        .filter(([de, a]) => lusGeste.includes(de) && luControlePermis(app, outil, a))
        .map(([, a]) => a);
      for (const ch of [...Object.values(vers), ...Object.keys(constantes)]) {
        const g = cheminControle(app, outil, ch);
        if (g?.genre === "hors" || (g?.genre === "texte" && !libresOutil.includes(ch) && !lusVers.includes(ch))) refus(`${app} : champ contrôlé « ${ch} » hors d'un texte libre`);
      }
      // Un outil fermé (CHAMPS_FERMES) : un champ n'y est que contrôlé ou fermé, jamais au bout d'un chemin, et une constante
      // fermée a sa forme. Le sas refuserait l'appel ; la table l'est avant. Seule exception (lot N2) : le premier élément
      // d'un champ fermé d'une liste (cheminFermeListe, « emails.0 »), par un champ du geste, jamais par une constante.
      const fermes = champsFermes(app, outil);
      if (fermes) {
        for (const ch of Object.values(vers))
          if (!cheminControle(app, outil, ch) && !Object.hasOwn(fermes, ch) && !cheminFermeListe(app, outil, ch)) refus(`${app} : champ « ${ch} » hors de la liste fermée`);
        for (const ch of Object.keys(constantes)) if (!cheminControle(app, outil, ch) && !Object.hasOwn(fermes, ch)) refus(`${app} : champ « ${ch} » hors de la liste fermée`);
      }
      for (const [ch, v] of Object.entries(constantes)) {
        const g = cheminControle(app, outil, ch);
        if ((g?.genre === "forme" && !(v === null || v === "" || g.forme(v))) || (fermes && Object.hasOwn(fermes, ch) && !valeurFermee(app, outil, ch, v)))
          refus(`${app} : constante « ${ch} » hors de sa forme`);
      }
    }
    // Les formes fermées ne sont pas énumérées dans le type : l'objet bâti y est ramené (Correspondance).
    applications[app] = {
      outil: c.outil as string,
      champs: vers,
      ...(c.version !== undefined ? { version: c.version as string } : {}),
      ...(libresOutil.length ? { libres: [...libresOutil] } : {}),
      ...(Object.keys(constantes).length ? { constantes } : {}),
      ...(Object.keys(dates).length ? { dates } : {}),
      ...(entiers !== undefined ? { entiers: [...(entiers as string[])] } : {}),
      ...(Object.keys(prefixes).length ? { prefixes } : {}),
      ...Object.fromEntries(NOMS_FORMES.flatMap((f) => (c[f] !== undefined ? [[f, [...(c[f] as string[])]]] : []))),
      ...(Object.keys(identite).length ? { identite } : {}),
      ...(filtres.length ? { filtres } : {}),
      ...(c.coupe !== undefined ? { coupe: c.coupe as CoupeReponse } : {}),
      ...(Object.keys(cellules).length ? { cellules } : {}),
      ...(c.grille !== undefined ? { grille: { ...(c.grille as { onglet: string; ligne?: string }) } } : {}),
    } as Correspondance;
  }
  return {
    genre: x.genre as GenreGeste,
    entree: { type: "object", properties, ...(requis ? { required: [...(requis as string[])] } : {}) },
    applications,
    ...(lusGeste.length ? { lus: [...lusGeste] } : {}),
  };
}

/** La table entière, vérifiée : un geste invalide la refuse toute. */
export function lireGestes(x: unknown, familles?: Record<string, string[]>): Map<string, Geste> {
  if (!objet(x) || !clesExactes(x, ["version", "gestes"]) || x.version !== VERSION_GESTES || !objet(x.gestes)) throw new GestesInvalides("gestes : table invalide");
  const noms = Object.keys(x.gestes);
  if (!noms.length || noms.length > BORNES.gestes) throw new GestesInvalides("gestes : table invalide");
  return new Map(noms.map((n) => [n, lireGeste(n, (x.gestes as Record<string, unknown>)[n], familles)]));
}

/**
 * Les cellules écrites dans le code (CELLULES), vérifiées au chargement (W13) : le chemin de l'objet de la ligne est
 * « <liste>.0.<ligne> », deux noms simples ; la lecture, s'il y en a une, nomme une coupe écrite pour son application et son
 * outil, dont le plafond tient la page et le nombre de lignes que ses constantes demandent. Cette coupe a exactement ses deux
 * chemins, la date de chaque ligne et ses valeurs simples (« <liste>[].createdTime », « <liste>[].<ligne>.* »), et n'exige
 * que la liste (relecture du 12.12.2026) : un chemin ajouté plus tard (l'identifiant d'une ligne) empêche le chargement.
 */
export function cellulesDefValides(cellules: Readonly<Record<string, CellulesDef>>, coupes: Readonly<Record<string, CoupeReponseDef>> = COUPES_REPONSE): void {
  for (const [app, d] of Object.entries(cellules)) {
    const ok = SEGMENT.test(d.liste) && SEGMENT.test(d.ligne) && !INTERDITS.has(d.liste) && !INTERDITS.has(d.ligne) && d.chemin === `${d.liste}.0.${d.ligne}`;
    if (!ok) throw new GestesInvalides(`cellules ${app} : chemin invalide`);
    // Une lecture et une recherche (W15) : chacune sa coupe, de la même forme ; la recherche, une coupe à elle, jamais celle
    // de la lecture (la coupe dit au pont laquelle des deux part), et sa formule un champ qu'aucune constante ne pose.
    const lue = (l: Readonly<{ outil: string; coupe: CoupeReponse; constantes: Readonly<Record<string, Scalaire>> }>): boolean => {
      const coupe = Object.hasOwn(coupes, l.coupe) ? coupes[l.coupe] : undefined;
      const taille = [l.constantes.pageSize, l.constantes.maxRecords];
      return (
        !!coupe && coupe.application === app && coupe.outil === l.outil && l.outil !== d.outil &&
        JSON.stringify(coupe.chemins) === JSON.stringify([`${d.liste}[].createdTime`, `${d.liste}[].${d.ligne}.*`]) && JSON.stringify(coupe.exiges) === JSON.stringify([d.liste]) &&
        taille.every((n) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= (coupe.plafond ?? 0))
      );
    };
    if (d.lecture && !lue(d.lecture)) throw new GestesInvalides(`cellules ${app} : lecture invalide`);
    const r = d.recherche;
    if (
      r &&
      (!lue(r) || r.coupe === d.lecture?.coupe || !SEGMENT.test(r.formule) || INTERDITS.has(r.formule) || Object.hasOwn(r.constantes, r.formule) || Object.hasOwn(d.formes, r.formule))
    )
      throw new GestesInvalides(`cellules ${app} : recherche invalide`);
    const m = d.modification;
    if (
      m &&
      (m.outil === d.outil || m.outil === d.lecture?.outil || m.outil === r?.outil || !SEGMENT.test(m.chemin) || INTERDITS.has(m.chemin) || Object.hasOwn(m.formes, m.chemin) ||
        Object.entries(d.formes).some(([ch, f]) => m.formes[ch] !== f) || Object.keys(m.formes).length <= Object.keys(d.formes).length)
    )
      throw new GestesInvalides(`cellules ${app} : modification invalide`);
  }
}
cellulesDefValides(CELLULES);

/** Les gestes livrés, vérifiés au chargement : un fichier invalide empêche le clone de démarrer. */
export const GESTES = lireGestes(table);

/** Chaque geste réservé au titulaire est un geste de la table : un nom mal écrit ne réserverait rien (relecture de W3). */
export function reservesConnus(gestes: ReadonlyMap<string, Geste>, noms: readonly string[]): void {
  for (const n of noms) if (!gestes.has(n)) throw new GestesInvalides(`gestes : « ${n} », réservé au titulaire, absent de la table`);
}
reservesConnus(GESTES, GESTES_DU_TITULAIRE);

/** Chaque lecture d'identité nomme son application et un outil que l'instance ne réécrit pas : sinon elle serait introuvable. */
export function identitesValides(ids: Readonly<Record<string, Identite>>): void {
  for (const [n, i] of Object.entries(ids))
    if (!forme(i.application, APPLICATION, BORNES.nom) || !forme(i.outil, OUTIL, BORNES.outil)) throw new GestesInvalides(`identité « ${n} » : nom d'outil invalide`);
}
identitesValides(IDENTITES);

/** Chaque lecture déclarée est l'outil d'un geste « lire » de la table, pour la même application : sinon le clone ne démarre pas. */
export function lecturesDeclareesValides(gestes: ReadonlyMap<string, Geste>, declarees: Readonly<Record<string, readonly string[]>>): void {
  for (const [app, outils] of Object.entries(declarees))
    for (const outil of outils)
      if (![...gestes.values()].some((g) => g.genre === "lire" && Object.hasOwn(g.applications, app) && g.applications[app].outil === outil))
        throw new GestesInvalides(`lecture déclarée « ${app} : ${outil} » : aucun geste « lire » de la table ne l'appelle`);
}
lecturesDeclareesValides(GESTES, LECTURES_DECLAREES);
lecturesDeclareesValides(GESTES, LECTURES_DECLAREES_CLE);

/**
 * Chaque conversion des micros (W9) vise l'outil d'un geste « lire » de la table, pour la même application, et ses chemins sont
 * des noms ; les clés d'une réponse vide aussi, jamais la liste des lignes ni un montant en micros : sinon le clone ne démarre
 * pas.
 */
export function conversionsValides(gestes: ReadonlyMap<string, Geste>, conversions: Readonly<Record<string, MicrosDef>>): void {
  for (const [n, d] of Object.entries(conversions)) {
    const lue = [...gestes.values()].some((g) => g.genre === "lire" && Object.hasOwn(g.applications, d.application) && g.applications[d.application].outil === d.outil);
    const noms =
      [d.lignes, ...d.chemins.flat(), ...d.vide].every((k) => SEGMENT.test(k) && !INTERDITS.has(k)) && d.chemins.length > 0 && d.chemins.every((c) => c.length > 0 && CLE_MICROS.test(c[c.length - 1])) &&
      !d.vide.includes(d.lignes) && !d.vide.some((k) => CLE_MICROS.test(k)) && d.vide.includes(d.videAvec);
    if (!lue || !noms) throw new GestesInvalides(`conversion des micros « ${n} » : invalide`);
  }
  // Une seule conversion par lecture (relecture de S2c) : conversionMicros prend la première, une seconde serait masquée.
  const vues = new Set<string>();
  for (const [n, d] of Object.entries(conversions)) {
    const k = `${d.application}\u0000${d.outil}`;
    if (vues.has(k)) throw new GestesInvalides(`conversion des micros « ${n} » : une autre vise déjà ${d.application} : ${d.outil}`);
    vues.add(k);
  }
}
conversionsValides(GESTES, CONVERSIONS_MICROS);

/**
 * Chaque dépassement (W9) vise un geste « lire » de la table qui appelle l'outil de sa conversion, pour la même application ;
 * sa dépense et son budget sont deux chemins de cette conversion ; la requête du geste finit par la limite qu'il dit
 * (« LIMIT <plafond> ») : sinon le clone ne démarre pas.
 */
export function depassementsValides(gestes: ReadonlyMap<string, Geste>, depassements: Readonly<Record<string, DepassementDef>>): void {
  for (const [n, d] of Object.entries(depassements)) {
    const g = gestes.get(n);
    const c = g && g.genre === "lire" && Object.hasOwn(g.applications, d.conversion.application) ? g.applications[d.conversion.application] : undefined;
    const chemin = (ch: readonly string[]) => d.conversion.chemins.some((x) => x.length === ch.length && x.every((k, i) => k === ch[i]));
    const limite = Object.values(c?.constantes ?? {}).some((v) => typeof v === "string" && v.endsWith(` LIMIT ${d.plafond}`));
    // Le fuseau du compte (correction de Julien du 11.12.2026) : un champ de la liste de la requête, et son chemin dans la
    // ligne, fait de noms ; sans lui, les jours du mois se compteraient à un autre fuseau que celui de « THIS_MONTH ».
    const fuseau =
      !!d.fuseau && typeof d.fuseau.requete === "string" && /^[a-z_]+(?:\.[a-z_]+)+$/.test(d.fuseau.requete) && Object.values(c?.constantes ?? {}).some((v) => typeof v === "string" && champsDemandes(v).includes(d.fuseau.requete)) &&
      d.fuseau.chemin.length > 0 && d.fuseau.chemin.every((k) => SEGMENT.test(k) && !INTERDITS.has(k)) && !chemin(d.fuseau.chemin);
    if (!c || c.outil !== d.conversion.outil || !chemin(d.depense) || !chemin(d.budget) || d.depense.join(".") === d.budget.join(".") || !Number.isInteger(d.plafond) || d.plafond < 1 || !limite || !fuseau)
      throw new GestesInvalides(`dépassement « ${n} » : invalide`);
  }
}
/** Les champs qu'une requête GAQL demande : la liste entre « SELECT » et « FROM », séparée par des virgules. */
const champsDemandes = (q: string): string[] => {
  const l = /^SELECT (.+?) FROM /.exec(q)?.[1];
  return l === undefined ? [] : l.split(",").map((x) => x.trim());
};
depassementsValides(GESTES, DEPASSEMENTS);

/**
 * Chaque limite dite (W9, COUPES_DITES) vise un geste « lire » de la table qui appelle l'outil de sa conversion, pour la même
 * application, dont la requête finit par cette limite (« LIMIT <plafond> ») : sinon le clone ne démarre pas.
 */
export function coupesValides(gestes: ReadonlyMap<string, Geste>, coupes: Readonly<Record<string, CoupeDef>>): void {
  for (const [n, d] of Object.entries(coupes)) {
    const g = gestes.get(n);
    const c = g && g.genre === "lire" && Object.hasOwn(g.applications, d.conversion.application) ? g.applications[d.conversion.application] : undefined;
    const limite = Object.values(c?.constantes ?? {}).some((v) => typeof v === "string" && v.endsWith(` LIMIT ${d.plafond}`));
    if (!c || c.outil !== d.conversion.outil || !Number.isInteger(d.plafond) || d.plafond < 1 || !limite) throw new GestesInvalides(`limite dite « ${n} » : invalide`);
  }
}
coupesValides(GESTES, COUPES_DITES);

/** La coupe fermée (W10) que nomme une correspondance, ou rien. */
const coupeDeLaCorrespondance = (c: Correspondance): CoupeReponseDef | undefined =>
  c.coupe !== undefined && Object.hasOwn(COUPES_REPONSE, c.coupe) ? (COUPES_REPONSE as Readonly<Record<string, CoupeReponseDef>>)[c.coupe] : undefined;

/**
 * Chaque clé refusée (W9, CLES_REFUSEES) vise l'outil d'un geste « lire » de la table, et c'est un nom ; quand la
 * correspondance de ce geste nomme une coupe (W10, relecture du 11.12.2026), une clé de la racine que la coupe garde entière,
 * une feuille de ses chemins, pour que sa présence soit relue telle quelle : sinon le clone ne démarre pas.
 */
export function clesRefuseesValides(gestes: ReadonlyMap<string, Geste>, refus: Readonly<Record<string, ClesRefuseesDef>>): void {
  for (const [n, d] of Object.entries(refus)) {
    const g = gestes.get(n);
    const c = g && g.genre === "lire" && Object.hasOwn(g.applications, d.application) ? g.applications[d.application] : undefined;
    const coupe = c && coupeDeLaCorrespondance(c);
    if (!c || c.outil !== d.outil || !d.cles.length || !d.cles.every((k) => SEGMENT.test(k) && !INTERDITS.has(k)) || (c.coupe !== undefined && !(coupe && d.cles.every((k) => coupe.chemins.includes(k)))))
      throw new GestesInvalides(`clés refusées « ${n} » : invalides`);
  }
}
clesRefuseesValides(GESTES, CLES_REFUSEES);

/**
 * Chaque lien exigé (W9, LIENS_EXIGES) vise l'outil d'un geste « lire » de la table ; sa clé est un nom, et, quand la
 * correspondance de ce geste nomme une coupe (W10, relecture du 11.12.2026), une des clés que la coupe exige ; son gabarit
 * commence par « https:// » et chacun de ses chemins, un au moins, est celui d'un champ du geste à forme fermée chez l'outil
 * (un entier, un compte ou un dépôt GitHub) ; ses chemins sans casse en sont : sinon le clone ne démarre pas.
 */
export function liensExigesValides(gestes: ReadonlyMap<string, Geste>, liens: Readonly<Record<string, LienExigeDef>>): void {
  for (const [n, d] of Object.entries(liens)) {
    const g = gestes.get(n);
    const c = g && g.genre === "lire" && Object.hasOwn(g.applications, d.application) ? g.applications[d.application] : undefined;
    const morceaux = morceauxDuGabarit(typeof d.gabarit === "string" ? d.gabarit : "");
    const chemins = morceaux.flatMap((m) => (m.chemin !== undefined ? [m.chemin] : []));
    const fermes = c ? [...(c.entiers ?? []), ...(c[FORME_COMPTE_GITHUB] ?? []), ...(c[FORME_DEPOT_GITHUB] ?? [])] : [];
    const coupe = c && coupeDeLaCorrespondance(c);
    const ok =
      !!c && c.outil === d.outil && SEGMENT.test(d.cle) && !INTERDITS.has(d.cle) && (c.coupe === undefined || (!!coupe && coupe.exiges.includes(d.cle))) &&
      d.gabarit.startsWith("https://") && chemins.length > 0 &&
      morceaux.every((m) => m.chemin !== undefined || !/[{}]/.test(m.texte!)) &&
      chemins.every((ch) => fermes.includes(ch) && Object.values(c.champs).includes(ch)) && d.sansCasse.every((ch) => chemins.includes(ch));
    if (!ok) throw new GestesInvalides(`lien exigé « ${n} » : invalide`);
  }
}
liensExigesValides(GESTES, LIENS_EXIGES);

/**
 * Chaque commentaire contrôlé (W9, COMMENTAIRES_CONTROLES) vise un geste « engager » de la table qui appelle son outil, pour la
 * même application, et un champ de texte libre de ce geste, déclaré « libres » chez l'outil ; son ticket, un numéro « entiers »,
 * un compte « proprietaires_github » et un dépôt « depots_github » de la correspondance : sinon le clone ne démarre pas.
 */
export function commentairesValides(gestes: ReadonlyMap<string, Geste>, controles: Readonly<Record<string, CommentaireDef>>): void {
  for (const [n, d] of Object.entries(controles)) {
    const g = gestes.get(n);
    const c = g && g.genre === "engager" && Object.hasOwn(g.applications, d.application) ? g.applications[d.application] : undefined;
    const vers = c && Object.hasOwn(c.champs, d.champ) ? c.champs[d.champ] : undefined;
    // Le ticket commenté : trois chemins que la correspondance remplit, le numéro en entier, le compte et le dépôt GitHub.
    const chemins = c ? Object.values(c.champs) : [];
    const ticket = !!c && chemins.includes(d.numero) && !!c.entiers?.includes(d.numero) && chemins.includes(d.compte) && !!c[FORME_COMPTE_GITHUB]?.includes(d.compte) &&
      chemins.includes(d.depot) && !!c[FORME_DEPOT_GITHUB]?.includes(d.depot);
    if (!c || c.outil !== d.outil || vers === undefined || !c.libres?.includes(vers) || g?.entree.properties[d.champ]?.type !== "string" || !SEGMENT.test(d.mentions) || INTERDITS.has(d.mentions) || !ticket)
      throw new GestesInvalides(`commentaire contrôlé « ${n} » : invalide`);
  }
}
commentairesValides(GESTES, COMMENTAIRES_CONTROLES);

/**
 * Les fiches lues (W16, choix de Julien du 14.12.2026), écrites dans le fichier de leur application (« fiches_lues ») : par
 * application, puis par geste de recherche, la lecture dont la réponse coupée donne l'identifiant d'une fiche, relu par le
 * calcul « fiche_lue » du moteur (src/titulaire/workflows.ts, ficheDeLaReponse). Close et folk s'y brancheront par leur seul
 * fichier.
 */
export const FICHES_LUES: Readonly<Record<string, Readonly<Record<string, DeclarationFicheLue>>>> = parApplication(APPLICATIONS, "fiches_lues", (o) => o);
/** Le champ d'un geste qui reçoit l'identifiant d'une fiche lue : il ne vient que du calcul « fiche_lue » (correspondre). */
export const CHAMP_FICHE = "fiche";
/** Les formes d'identifiants que nomme une fiche lue : une valeur à l'une d'elles n'arrive au pont que par « fiche ». */
export const FORMES_FICHES: ReadonlySet<string> = new Set(Object.values(FICHES_LUES).flatMap((o) => Object.values(o).map((d) => d.forme)));
/** La fiche lue de cette recherche chez cette application, ou rien. */
export const ficheLue = (application: string, geste: string): DeclarationFicheLue | undefined =>
  Object.hasOwn(FICHES_LUES, application) && Object.hasOwn(FICHES_LUES[application], geste) ? FICHES_LUES[application][geste] : undefined;
/** Les gestes de recherche qui ont une fiche lue chez au moins une application. */
export const GESTES_FICHES: ReadonlySet<string> = new Set(Object.values(FICHES_LUES).flatMap((o) => Object.keys(o)));

/**
 * Chaque fiche lue vise un geste « lire » de la table, chez la même application, au même outil et à la même coupe ; la coupe
 * garde la liste à la racine, l'identifiant et les adresses de chaque fiche, et chaque chemin d'une preuve de réponse entière ;
 * la forme est une forme fermée des fichiers. Un geste qui reçoit une fiche la reçoit par « fiche » seulement, à une forme de
 * fiche lue, et une forme de fiche lue n'est posée par aucun autre champ : sinon le clone ne démarre pas.
 */
export function fichesLuesValides(gestes: ReadonlyMap<string, Geste>, fiches: typeof FICHES_LUES): void {
  for (const [application, o] of Object.entries(fiches))
    for (const [n, d] of Object.entries(o)) {
      const g = gestes.get(n);
      const c = g && g.genre === "lire" && Object.hasOwn(g.applications, application) ? g.applications[application] : undefined;
      const coupe = c ? coupeDeLaCorrespondance(c) : undefined;
      const garde = (ch: string) => !!coupe?.chemins.includes(ch);
      const preuves = [d.entiere.total, d.entiere.fini, d.entiere.encore].filter((x): x is string => x !== undefined);
      const page = d.entiere.page === undefined || Object.values(c?.constantes ?? {}).includes(d.entiere.page);
      if (!c || c.outil !== d.outil || c.coupe !== d.coupe || coupe?.application !== application || !garde(`${d.liste}[].${d.identifiant}`) || !garde(`${d.liste}[].${d.adresses}`) ||
        !preuves.every(garde) || !page || !Object.hasOwn(FORMES_FERMEES, d.forme))
        throw new GestesInvalides(`fiche lue « ${application}.${n} » : invalide`);
    }
  for (const [n, g] of gestes)
    for (const [application, c] of Object.entries(g.applications))
      for (const [de, vers] of Object.entries(c.champs)) {
        const f = formeDe(c, vers);
        if ((f !== undefined && FORMES_FICHES.has(f)) !== (de === CHAMP_FICHE)) throw new GestesInvalides(`${n}.${application} : « ${de} » et la forme d'une fiche lue`);
      }
}
fichesLuesValides(GESTES, FICHES_LUES);

/** Le geste d'une étape « geste_<famille>__<geste> », ou null. */
export function gesteDe(toolId: unknown): { nom: string; geste: Geste } | null {
  if (typeof toolId !== "string" || !toolId.startsWith(PREFIXE_GESTE)) return null;
  const nom = toolId.slice(PREFIXE_GESTE.length);
  const geste = GESTES.get(nom);
  return geste ? { nom, geste } : null;
}

/** La famille d'un geste : le début de son nom « <famille>__<geste> ». */
export const familleDuGeste = (nom: string): string => nom.split("__")[0];

export const estGeste = (toolId: unknown): boolean => typeof toolId === "string" && toolId.startsWith(PREFIXE_GESTE);
