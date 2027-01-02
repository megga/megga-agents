// Les applications à clé d'API (sous-lot 26.4, docs/clone-agent/27-applications-a-cle.md) : la seconde voie de connexion.
// Le titulaire colle sa clé dans une fenêtre de l'app ; l'instance la garde chiffrée ; les intégrations libres (licence MIT)
// tournent dans nos Workers d'applications, appelés par le relais seul. Les applications à bouton (OAuth) restent chez le
// fournisseur de connexions. Rien ici n'est montré au client tel quel : les noms des applications seulement.

import { CHAMPS_FERMES, champsControles, ECRITURES_CONTROLEES } from "./ecritures";
import { FAMILLES, type FamilleApplications } from "./familles-applications";
import { batirForme, type DeclarationForme } from "./formes";
import { APPLICATIONS, ApplicationsInvalides, lieu, type Controle, type Depot, type FichierApplication, type Provenance } from "./tables-applications";
import type { OutilTiers, ReponseTiers } from "./tiers";

/**
 * Un champ de la clé, tel que la fenêtre le demande : son nom chez l'intégration, s'il se masque à la saisie, et ce qu'il
 * accepte. Un champ secret a sa forme (FORME_COMMUNE par défaut) ; un champ à choix (le plan d'un compte DeepL) a sa liste de
 * valeurs, et rien d'autre ne passe.
 */
export interface ChampCle {
  nom: string;
  secret: boolean;
  /** La forme de la valeur, longueur comprise ; FORME_COMMUNE sans elle. Toujours dans les lettres de SURE (cleValide). */
  forme?: RegExp;
  /**
   * La déclaration de cette forme, telle que le fichier de l'application l'écrit (S2e, commun/formes.ts) : du JSON, rendu à la
   * console avec le champ (src/titulaire/tiers.ts, fenetreCle), qui en bâtit la même expression.
   */
  declaration?: DeclarationForme;
  /** Les seules valeurs permises d'un champ à choix, non secret. */
  valeurs?: readonly string[];
  /**
   * Un champ qui n'est pas une clé, hors des lettres de SURE, avec sa propre règle : l'adresse du service du titulaire
   * (adresseSure), ou l'identifiant de connexion d'un compte, souvent un e-mail (IDENTIFIANT). Jamais secret.
   */
  sorte?: "adresse" | "identifiant";
  /**
   * Les espaces ASCII ôtées à l'entrée de la clé dans l'instance (brancherCle), avant cleValide et avant l'enregistrement
   * (cleNormalisee) : le mot de passe d'application de WordPress, que WordPress affiche en six groupes de quatre séparés par
   * des espaces. Ce champ seul.
   */
  sansEspaces?: boolean;
  /**
   * Un identifiant (sorte « identifiant ») qui accepte des espaces à l'intérieur (IDENTIFIANT_ESPACES) : l'identifiant de
   * connexion de WordPress, qui peut en avoir (« Jean Dupont »), choix de Julien du 12.12.2026. Ce champ seul ; les autres
   * identifiants (Odoo) gardent IDENTIFIANT.
   */
  espaces?: boolean;
  /** La valeur que la fenêtre propose d'avance, modifiable (l'adresse du service hébergé d'Invoice Ninja). */
  defaut?: string;
  /**
   * Un champ que la fenêtre ne demande jamais : l'instance le déduit des autres champs (cleNormalisee), avant cleValide (26.8,
   * le plan d'un compte DeepL, lu dans sa clé).
   */
  deduit?: (cle: Record<string, unknown>) => string;
}

/** Une application à clé du catalogue de MEGGA. */
export interface ApplicationCle {
  /** Son nom court : « stripe », « notion ». Dans la table des serveurs, « k-<nom court> ». */
  id: string;
  nom: string;
  /** Le Worker d'applications qui la porte (un par famille). */
  famille: FamilleApplications;
  /** Ce que la clé demande : un secret seul (SECRET_TEXT) ou plusieurs champs (CUSTOM_AUTH). */
  genreCle: "SECRET_TEXT" | "CUSTOM_AUTH";
  champs: readonly ChampCle[];
  /** Ce que le service contient, pour le modèle (en anglais), avant qu'il ne l'ouvre. */
  sujet: string;
  /** Seulement les lectures arrivent au modèle (Stripe, choix de Julien du 23.11.2026 pour le même service). */
  lectureSeule?: boolean;
  /** Le nom court de son logo officiel. */
  logo: string;
  /** Les seuls hôtes que son intégration peut joindre, en https : le Worker d'applications refuse tout le reste. */
  hotes: readonly string[];
  /**
   * Le champ de la clé qui donne l'adresse du service (sa boutique, son serveur) : son hôte s'ajoute à `hotes`, pour l'appel
   * qui porte cette clé seulement (applications/src/creer.ts). Ce champ est de la sorte « adresse ».
   */
  hoteDe?: string;
  /**
   * La clé part aussi en « Basic » (base64 de « utilisateur:mot de passe ») : les deux champs que l'intégration y met, le mot
   * de passe absent quand elle envoie « clé: » (Close). sansCle (applications/src/moteur.ts) masque aussi cette forme. Un mot
   * de passe que l'intégration écrit tel quel, au lieu d'un champ (lot A3, Freshservice : « clé:X » ; lot A9, Toggl Track :
   * « jeton:api_token ») : `motDePasseLitteral`, jamais avec `motDePasse`.
   */
  basic?: { utilisateur: string; motDePasse?: string; motDePasseLitteral?: string };
  /**
   * Les actions qui prennent un nom de modèle libre (Odoo : `model`) : le champ, les modèles jamais permis, quelle que soit
   * l'action (« ir.* » : tout ce qui commence par « ir. »), et ceux permis seulement à une action marquée lecture ou
   * recherche (`lectureSeule`, écrits de même), et ceux qu'une écriture ne vise jamais mais qu'une valeur peut lier
   * (`jamaisEcrits` ; modelePermis, modeleLiable). Le Worker d'applications refuse aussi toute valeur qui n'a pas la forme d'un
   * nom de modèle (modelePermis). `champsDe` : l'action de l'intégration par laquelle le Worker lit les champs d'un modèle
   * chez l'éditeur (applications/src/valeurs.ts, lectureDesChamps), pour relire les valeurs d'une écriture (relus,
   * « valeurs ») ; sans elle, ces écritures sont refusées.
   */
  modeles?: { champ: string; refuses: readonly string[]; lectureSeule?: readonly string[]; jamaisEcrits?: readonly string[]; champsDe?: string };
  /**
   * Les champs relus avant tout appel, par action, avec leur règle (choix de Julien du 13.12.2026, Odoo ; commun/odoo.ts) :
   * un domaine, un tri, une méthode et ses arguments, relus par le Worker d'applications et par l'instance ; les valeurs
   * d'une écriture, par le Worker seul, avec les champs du modèle lus chez l'éditeur (applications/src/valeurs.ts).
   */
  relus?: Readonly<Record<string, Readonly<Record<string, Relu>>>>;
  /**
   * Les descriptions de champs vues par le modèle à la place de celles de l'intégration, par action (en anglais). Chacune tient
   * en cent signes : l'instance n'en garde pas plus (src/titulaire/tiers.ts, schemaPropre).
   */
  descriptions?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * La description d'une action de lecture vue par le modèle et par le sas à la place de celle de l'intégration, par action
   * (W15, en anglais) : Coda, `list_rows`, dont la description du paquet renvoie vers « Delete Rows » et ferait d'une
   * recherche une action au plancher (src/titulaire/tiers.ts, genreTiers). Le Worker ne la prend que pour une action que
   * l'intégration classe en lecture ou en recherche : une écriture garde toujours la sienne.
   */
  lecturesDecrites?: Readonly<Record<string, string>>;
  /**
   * Une liste fermée d'actions que l'intégration marque `audience: "both"` (pour un écran et pour un agent), offertes en plus
   * de celles marquées « ai » (PandaDoc : l'envoi d'un document et son rappel). Une action de la liste qui ne serait plus
   * marquée « both » n'est plus offerte. Le Worker d'applications (applications/src/moteur.ts, outils) tient cette liste pour
   * ce qu'il offre comme pour ce qu'il fait ; l'instance ne reçoit que sa liste.
   */
  actionsAjoutees?: readonly string[];
  /**
   * Les actions jamais offertes pour cette application, en plus de `custom_api_call` (PandaDoc : `download_document`, qui
   * écrit un fichier par `files.write`, que le contexte du Worker refuse : elle échoue toujours après le téléchargement ;
   * WordPress et PandaDoc : leurs écritures de texte hors des écritures contrôlées, W11).
   */
  actionsExclues?: readonly string[];
  /**
   * Les lectures réservées aux workflows (choix de Julien du 16.12.2026, Formbricks : `list_responses_ai`, qui rendrait au modèle
   * les attributs du contact, les champs cachés et les métadonnées de chaque réponse) : jamais offertes à un agent en
   * conversation (src/titulaire/tiers.ts, lignesTiers), faites seulement par le pont d'un geste avec la coupe de leur réponse.
   * L'instance (tiers.ts, appeler) et le relais (relais/src/applications.ts, appelerApplication) refusent tout appel sans cette
   * coupe, avant qu'il parte. Chacune a sa coupe d'application à clé dans le même fichier (« coupes », `cle`), et n'est pas
   * exclue ; sinon le chargement échoue (tableCle). Le Worker d'applications les offre et les fait comme les autres.
   */
  actionsDesWorkflows?: readonly string[];
  /**
   * Les champs jamais offerts, par action (choix de Julien du 13.12.2026 : `transaction_id` de `update_order` chez
   * WooCommerce). Le Worker d'applications (applications/src/moteur.ts) les ôte du schéma et refuse l'appel qui en porte un,
   * quelle qu'en soit la valeur, tant que l'intégration le déclare : un champ qu'elle ne déclare plus n'est jamais lu. Une
   * action dont un champ exclu est obligatoire n'est pas offerte. Un workflow ne les vise jamais (commun/gestes.ts).
   */
  champsExclus?: Readonly<Record<string, readonly string[]>>;
  /**
   * Une application fermée (W11, choix de Julien du 12.12.2026 : WordPress et PandaDoc) : les actions sans texte libre qui restent à
   * valider, relevées une à une dans l'intégration, ses écritures qui n'ont qu'un identifiant (corbeille, suppression) et
   * les recherches que le plancher du sas garde à valider. Avec les écritures contrôlées (commun/ecritures.ts), ce sont ses
   * seules écritures offertes par le Worker, gardées par l'instance et laissées passer par le sas (actionPermise) : une
   * écriture que l'intégration ajouterait n'est jamais offerte. Une application des écritures contrôlées (P1 : Pipedrive)
   * est fermée même sans cette liste : absente, elle vaut une liste vide.
   */
  actionsSansTexte?: readonly string[];
  /**
   * Les actions au plancher de MEGGA, déclarées ici (W11, choix de Julien du 12.12.2026) : signer, supprimer, mettre à la
   * corbeille. Au plancher quelle que soit leur description, partout où il compte : leur genre (src/titulaire/tiers.ts,
   * genreTiers), la carte et la preuve d'identité d'un « oui » (auPlancherModele). Le plancher lu dans le nom et la
   * description s'y ajoute, jamais ne s'y substitue.
   */
  actionsAuPlancher?: readonly string[];
  /**
   * La clé se donne aussi par la page d'accord de l'éditeur (26.8, choix de Julien du 12.12.2026) : le titulaire n'y donne
   * que l'adresse de son site, l'éditeur crée la clé et la rend (tiers.ts, accordApplication et retourAccord). Les champs
   * restent le secours, quand le site n'offre pas cette page.
   */
  accord?: boolean;
  /**
   * Les listes lues chez l'éditeur que le modèle remplit lui-même, par action (lot N2, décision 3 de Julien du 14.12.2026 :
   * `list_ids` de `create_email_campaign` chez Brevo). Seulement une entrée de LISTES_OUVERTES, qu'il faut aussi déclarer ici.
   */
  listesOuvertes?: Readonly<Record<string, readonly string[]>>;
  /**
   * Chaque écriture porte l'identifiant du « oui » du titulaire (l'agence : l'en-tête `megga-accord`), que l'instance calcule
   * après ce « oui » (src/titulaire/instance.ts, trancherUn) et que l'intégration lit dans son contexte (`oui`). Sans lui, une
   * écriture est refusée par l'instance, puis par le Worker, avant tout réseau ; une lecture n'en porte jamais. Une application
   * qui ne le demande pas ne le reçoit pas. Rien à voir avec `accord`, la page d'accord d'un éditeur.
   */
  exigeOui?: boolean;
  /** Qui a dit le texte d'une écriture, par action (tables-applications.ts, Provenance). */
  provenances?: Readonly<Record<string, Provenance>>;
  /** La lecture qui juge une écriture avant sa proposition, par action (tables-applications.ts, Controle). */
  controles?: Readonly<Record<string, Controle>>;
  /** Les écritures qui portent des photos, par action (tables-applications.ts, Depot). */
  depots?: Readonly<Record<string, Depot>>;
}

/**
 * Les seules listes lues chez l'éditeur (MULTI_SELECT_DROPDOWN) qu'un fichier d'application peut ouvrir au modèle, par
 * application, action et champ, avec le type de leurs éléments (lot N2, décision 3 de Julien du 14.12.2026). Brevo,
 * create_email_campaign, list_ids : les listes de contacts d'une campagne, des nombres (le paquet 0.6.2 les relit par
 * `.map(Number)`). Chacune est un champ fermé de son action (commun/ecritures.ts) et doit être déclarée par le fichier de son
 * application (« cle », « listesOuvertes ») : une entrée qu'il ne déclare pas, ou une déclaration hors de cette liste, est
 * refusée au chargement (tableCle). Le Worker d'applications ne l'ouvre que si l'intégration la déclare en
 * MULTI_SELECT_DROPDOWN (applications/src/moteur.ts, outils).
 */
export const LISTES_OUVERTES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, "number">>>>>> = Object.freeze({
  brevo: Object.freeze({ create_email_campaign: Object.freeze({ list_ids: "number" as const }) }),
});

/** Le type des éléments d'une liste ouverte (LISTES_OUVERTES et le fichier de l'application), ou undefined. Des clés propres seulement. */
export function listeOuverte(a: ApplicationCle, action: string, champ: string): "number" | undefined {
  const declares = a.listesOuvertes && Object.hasOwn(a.listesOuvertes, action) ? a.listesOuvertes[action] : [];
  if (!declares.includes(champ) || !Object.hasOwn(LISTES_OUVERTES, a.id)) return undefined;
  const parAction = LISTES_OUVERTES[a.id];
  if (!Object.hasOwn(parAction, action) || !Object.hasOwn(parAction[action], champ)) return undefined;
  return parAction[action][champ];
}

/**
 * Une action permise pour une application (actionsSansTexte, W11) : toutes, sans liste fermée et hors des écritures
 * contrôlées ; sinon une lecture, une écriture contrôlée ou une action de la liste. Une application des écritures contrôlées
 * sans liste (Pipedrive) est fermée : aucune autre écriture (P1). `lecture` : le classement de l'intégration (lecture ou
 * recherche) pour le Worker et pour l'instance qui garde sa liste ; le genre gardé (« lire ») pour le sas, qui n'a plus ce
 * classement.
 */
export function actionPermise(a: ApplicationCle, nom: string, lecture: boolean): boolean {
  if (!a.actionsSansTexte && !Object.hasOwn(ECRITURES_CONTROLEES, a.id)) return true;
  return lecture || champsControles(a.id, nom) !== undefined || (a.actionsSansTexte ?? []).includes(nom);
}

/** Une lecture réservée aux workflows (actionsDesWorkflows) ; faux pour une application inconnue. */
export function reserveeAuxWorkflows(application: string, nom: string): boolean {
  return (applicationCle(application)?.actionsDesWorkflows ?? []).includes(nom);
}

/**
 * Les applications du bouton entièrement réservées aux workflows (« reservee_aux_workflows », choix de Julien du 16.12.2026 :
 * Google Business Profile), par leur nom chez le fournisseur de connexions.
 */
const APPLICATIONS_DES_WORKFLOWS: ReadonlySet<string> = new Set(APPLICATIONS.filter((f) => f.reservee_aux_workflows).map((f) => f.application));

/**
 * Une application du bouton dont aucun outil n'est offert, ouvert ni cherché par un agent (src/titulaire/tiers.ts, lignesTiers),
 * appelé seulement avec une coupe que pose l'interprète d'un workflow ; faux pour toute autre.
 */
export function applicationDesWorkflows(application: string): boolean {
  return APPLICATIONS_DES_WORKFLOWS.has(application);
}

/**
 * Un outil d'une application du bouton réservée aux workflows, reconnu par son nom (« GOOGLE_BUSINESS_PROFILE_… ») : le relais
 * (relais/src/<module du bouton>.ts) ne reçoit que lui. Le chargement exige que chaque coupe de l'application vise un tel nom.
 */
export function outilDesWorkflows(outil: string): boolean {
  // En majuscules : un nom en minuscules ne contourne pas le refus du relais, quelle que soit la lecture du fournisseur.
  const nom = outil.toUpperCase();
  for (const a of APPLICATIONS_DES_WORKFLOWS) if (nom.startsWith(`${a.toUpperCase()}_`)) return true;
  return false;
}

/**
 * Les outils d'une application du bouton mis au plancher par son fichier (« au_plancher », bloc G : effacer, remplacer tout un
 * contenu, copier vers un autre fichier, déplacer, changer les métadonnées, partager), par application, en majuscules.
 */
const AU_PLANCHER_BOUTON: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  APPLICATIONS.flatMap((f: FichierApplication) => (f.au_plancher ? [[f.application, new Set(f.au_plancher.map((x) => x.toUpperCase()))] as const] : [])),
);
/**
 * Une action mise au plancher par le fichier de son application : `actionsAuPlancher` d'une application à clé (W11), ou
 * `au_plancher` d'une application du bouton (bloc G), lue sans la casse comme outilDesWorkflows : un nom en minuscules
 * n'en sort pas. Faux pour une application inconnue.
 */
export function auPlancherDeclare(application: string, nom: string): boolean {
  return (applicationCle(application)?.actionsAuPlancher ?? []).includes(nom) || (AU_PLANCHER_BOUTON.get(application)?.has(nom.toUpperCase()) ?? false);
}

/** Les champs jamais offerts d'une action (champsExclus) ; aucun hors de la liste. Seulement une clé propre, jamais une du prototype. */
export function champsExclusDe(a: ApplicationCle, action: string): readonly string[] {
  return a.champsExclus && Object.hasOwn(a.champsExclus, action) ? a.champsExclus[action] : [];
}

/**
 * La règle d'un champ relu avant tout appel (ApplicationCle.relus, commun/odoo.ts) : un domaine, un tri, le nom d'une
 * méthode, ses arguments positionnels, ses arguments nommés, des noms de champs demandés, les valeurs d'une écriture.
 */
export type Relu = "domaine" | "tri" | "methode" | "arguments" | "options" | "champs" | "valeurs";

/** Les champs relus d'une action et leur règle (relus) ; aucun hors de la liste. Seulement des clés propres. */
export function relusDe(a: ApplicationCle, action: string): Readonly<Record<string, Relu>> {
  return a.relus && Object.hasOwn(a.relus, action) ? a.relus[action] : {};
}

/** Notre description d'une lecture (lecturesDecrites), ou undefined. Seulement une clé propre. */
export function lectureDecrite(a: ApplicationCle, action: string): string | undefined {
  return a.lecturesDecrites && Object.hasOwn(a.lecturesDecrites, action) ? a.lecturesDecrites[action] : undefined;
}

/** Notre description d'un champ (descriptions), ou undefined : celle de l'intégration reste. Seulement des clés propres. */
export function descriptionDe(a: ApplicationCle, action: string, champ: string): string | undefined {
  const d = a.descriptions && Object.hasOwn(a.descriptions, action) ? a.descriptions[action] : undefined;
  return d && Object.hasOwn(d, champ) ? d[champ] : undefined;
}

// Les familles des Workers d'applications (FAMILLES), dans un module sans import que vitest.config.ts lit aussi.
export { FAMILLES, liaisonApplications, workerApplications, type FamilleApplications, type LiaisonApplications } from "./familles-applications";

/**
 * Les champs déduits (ChampCle.deduit), choisis par un nom d'une liste fermée dans le fichier de leur application (S2e, sur la
 * méthode de S2c) : le plan d'un compte DeepL (26.8), « free » pour une clé finie par « :fx », « paid » sinon. Le nom choisi
 * est vérifié puis jamais gardé : le champ porte la fonction.
 */
export const DEDUCTIONS: Readonly<Record<string, (cle: Record<string, unknown>) => string>> = Object.freeze({
  plan_deepl: (c: Record<string, unknown>) => (typeof c.key === "string" && c.key.endsWith(":fx") ? "free" : "paid"),
});

/** Les règles d'un champ relu (Relu), pour vérifier un fichier. */
const RELUS: readonly Relu[] = ["domaine", "tri", "methode", "arguments", "options", "champs", "valeurs"];

/**
 * Le catalogue des applications à clé, rebâti des sections « cle » des fichiers (S2e, docs/clone-agent/29-plan-80-workflows.md) :
 * dans l'ordre de leur rang, chaque application gelée. Les formes des champs sont bâties par commun/formes.ts (un champ sans
 * forme garde FORME_COMMUNE), les déductions résolues dans DEDUCTIONS. Toute faute lève ApplicationsInvalides à son lieu :
 * une famille inconnue, une règle relue ou une déduction hors de sa liste, une déduction qu'aucun fichier ne choisit, un rang
 * repris, un champ qui croise mal ses règles (une adresse secrète ou à forme, un choix secret, des espaces hors d'un
 * identifiant, une valeur proposée hors d'une adresse sûre, une déduction sans liste de valeurs), un hôte de la clé ou un
 * « Basic » qui nomment un champ absent, un hôte fixe que adresseSure refuserait (relecture de sécurité de S2e : un nom non
 * public, un domaine de MEGGA, une étiquette punycode), une clé sans champ secret, une clé SECRET_TEXT qui n'a pas un seul
 * champ, secret. Les noms des actions (listes d'actions, champsExclus, relus, descriptions, modeles.champsDe) ne sont pas
 * croisés avec celles de l'intégration, que le chargement ne connaît pas : l'essai figé (test/applications-cle-s2e.test.ts)
 * les garde.
 */
export function tableCle(applications: readonly FichierApplication[]): readonly ApplicationCle[] {
  const l: ApplicationCle[] = [];
  const rangs = new Map<number, string>();
  const deductions = new Set<string>();
  for (const f of applications) {
    const d = f.cle;
    if (!d) continue;
    const refus = (motif: string, ...cles: string[]): never => {
      throw new ApplicationsInvalides(`${lieu(f.application, "cle", ...cles)} : ${motif}`);
    };
    const deja = rangs.get(d.rang);
    if (deja !== undefined) refus(`rang déjà pris par ${deja}.json`, "rang");
    rangs.set(d.rang, f.application);
    if (!(FAMILLES as readonly string[]).includes(d.famille)) refus(`famille « ${d.famille} » inconnue`, "famille");
    const champs = d.champs.map((c, i): ChampCle => {
      const k = ["champs", String(i)];
      if (c.sorte && (c.secret || c.forme || c.valeurs)) refus("une adresse ou un identifiant n'est ni secret, ni à forme, ni à choix", ...k);
      if (c.valeurs && (c.secret || c.forme)) refus("un champ à choix n'est ni secret, ni à forme", ...k);
      if (c.espaces && c.sorte !== "identifiant") refus("des espaces pour un identifiant seulement", ...k, "espaces");
      if (c.sansEspaces && c.sorte) refus("les espaces ôtées d'une clé seulement", ...k, "sansEspaces");
      if (c.defaut !== undefined && (c.sorte !== "adresse" || adresseSure(c.defaut) !== c.defaut)) refus("valeur proposée hors d'une adresse sûre", ...k, "defaut");
      let deduit: ChampCle["deduit"];
      if (c.deduit !== undefined) {
        if (!Object.hasOwn(DEDUCTIONS, c.deduit)) refus(`déduction « ${c.deduit} » inconnue`, ...k, "deduit");
        if (!c.valeurs) refus("une déduction a sa liste de valeurs", ...k, "deduit");
        deductions.add(c.deduit);
        deduit = DEDUCTIONS[c.deduit];
      }
      return Object.freeze({
        nom: c.nom,
        secret: c.secret,
        ...(c.forme ? { forme: batirForme(c.forme, true, (motif, ...cles) => refus(motif, ...k, "forme", ...cles)), declaration: c.forme } : {}),
        ...(c.valeurs ? { valeurs: c.valeurs } : {}),
        ...(c.sorte ? { sorte: c.sorte } : {}),
        ...(c.sansEspaces ? { sansEspaces: true } : {}),
        ...(c.espaces ? { espaces: true } : {}),
        ...(c.defaut !== undefined ? { defaut: c.defaut } : {}),
        ...(deduit ? { deduit } : {}),
      });
    });
    const noms = champs.map((c) => c.nom);
    if (!champs.some((c) => c.secret)) refus("aucun champ secret", "champs");
    if (d.genreCle === "SECRET_TEXT" && (champs.length !== 1 || !champs[0].secret)) refus("une clé SECRET_TEXT a un seul champ, secret", "champs");
    d.hotes.forEach((h, i) => {
      if (adresseSure(`https://${h}`) !== `https://${h}`) refus(`hôte « ${h} » refusé`, "hotes", String(i));
    });
    if (d.hoteDe !== undefined && champs.find((c) => c.nom === d.hoteDe)?.sorte !== "adresse") refus("champ d'adresse absent", "hoteDe");
    if (d.basic) for (const [k, v] of Object.entries(d.basic)) if (k !== "motDePasseLitteral" && !noms.includes(v)) refus("champ absent", "basic", k);
    // Le mot de passe écrit tel quel (lot A3) : jamais le nom d'un champ de la clé, que le masque prendrait pour la valeur.
    if (d.basic?.motDePasseLitteral !== undefined && noms.includes(d.basic.motDePasseLitteral)) refus("mot de passe pris pour un champ", "basic", "motDePasseLitteral");
    // Les listes ouvertes (lot N2) : chacune de LISTES_OUVERTES et champ fermé de son action ; chaque entrée de LISTES_OUVERTES
    // pour cette application, déclarée ici.
    const ouvertes = Object.hasOwn(LISTES_OUVERTES, f.application) ? LISTES_OUVERTES[f.application] : {};
    for (const [action, l] of Object.entries(d.listesOuvertes ?? {}))
      for (const champ of l) {
        if (!Object.hasOwn(ouvertes, action) || !Object.hasOwn(ouvertes[action], champ)) refus("liste hors de LISTES_OUVERTES", "listesOuvertes", action, champ);
        const fermes = f.champs_fermes ?? {};
        if (!Object.hasOwn(fermes, action) || !Object.hasOwn(fermes[action], champ))
          refus("liste ouverte hors des champs fermés", "listesOuvertes", action, champ);
      }
    for (const [action, champs] of Object.entries(ouvertes))
      for (const champ of Object.keys(champs))
        if (!(d.listesOuvertes && Object.hasOwn(d.listesOuvertes, action) && d.listesOuvertes[action].includes(champ))) refus("liste de LISTES_OUVERTES non déclarée", "listesOuvertes", action, champ);
    // Les lectures réservées aux workflows : chacune a sa coupe d'application à clé dans ce fichier, et n'est pas exclue (sans
    // coupe, aucun appel ne passerait ; exclue, le pont ne l'atteindrait pas).
    for (const action of d.actionsDesWorkflows ?? []) {
      if ((d.actionsExclues ?? []).includes(action)) refus("action réservée aux workflows et exclue", "actionsDesWorkflows", action);
      if (!Object.values(f.coupes ?? {}).some((c) => c.cle === true && c.outil === action)) refus("action réservée aux workflows sans sa coupe", "actionsDesWorkflows", action);
    }
    // Un contrôle est une autre action, offerte, qui n'a pas elle-même de contrôle.
    for (const [action, c] of Object.entries(d.controles ?? {}))
      if (Object.hasOwn(d.controles ?? {}, c.action) || [...(d.actionsExclues ?? []), ...(d.actionsDesWorkflows ?? [])].includes(c.action)) refus("action de contrôle refusée", "controles", action);
    // Un dépôt ne part qu'après un « oui » : l'application l'exige, et la lecture qu'il fait est offerte.
    for (const [action, c] of Object.entries(d.depots ?? {}))
      if (!d.exigeOui || Object.hasOwn(d.depots ?? {}, c.deja.action) || [action, c.deja.action].some((x) => [...(d.actionsExclues ?? []), ...(d.actionsDesWorkflows ?? [])].includes(x))) refus("dépôt refusé", "depots", action);
    for (const [action, r] of Object.entries(d.relus ?? {})) for (const [champ, v] of Object.entries(r)) if (!(RELUS as readonly string[]).includes(v)) refus(`règle « ${v} » inconnue`, "relus", action, champ);
    l.push(
      Object.freeze({
        id: f.application,
        nom: d.nom,
        famille: d.famille as FamilleApplications,
        genreCle: d.genreCle,
        champs: Object.freeze(champs),
        sujet: d.sujet,
        ...(d.lectureSeule ? { lectureSeule: true } : {}),
        logo: d.logo,
        hotes: d.hotes,
        ...(d.hoteDe !== undefined ? { hoteDe: d.hoteDe } : {}),
        ...(d.basic ? { basic: d.basic } : {}),
        ...(d.modeles ? { modeles: d.modeles } : {}),
        ...(d.relus ? { relus: d.relus as Readonly<Record<string, Readonly<Record<string, Relu>>>> } : {}),
        ...(d.descriptions ? { descriptions: d.descriptions } : {}),
        ...(d.lecturesDecrites ? { lecturesDecrites: d.lecturesDecrites } : {}),
        ...(d.actionsAjoutees ? { actionsAjoutees: d.actionsAjoutees } : {}),
        ...(d.actionsExclues ? { actionsExclues: d.actionsExclues } : {}),
        ...(d.actionsDesWorkflows ? { actionsDesWorkflows: d.actionsDesWorkflows } : {}),
        ...(d.champsExclus ? { champsExclus: d.champsExclus } : {}),
        ...(d.actionsSansTexte ? { actionsSansTexte: d.actionsSansTexte } : {}),
        ...(d.actionsAuPlancher ? { actionsAuPlancher: d.actionsAuPlancher } : {}),
        ...(d.accord ? { accord: true } : {}),
        ...(d.listesOuvertes ? { listesOuvertes: d.listesOuvertes } : {}),
        ...(d.exigeOui ? { exigeOui: true } : {}),
        ...(d.provenances ? { provenances: d.provenances } : {}),
        ...(d.controles ? { controles: d.controles } : {}),
        ...(d.depots ? { depots: d.depots } : {}),
      }),
    );
  }
  for (const n of Object.keys(DEDUCTIONS)) if (!deductions.has(n)) throw new ApplicationsInvalides(`déduction « ${n} » choisie par aucun fichier`);
  const parRang = (x: ApplicationCle) => applications.find((f) => f.application === x.id)!.cle!.rang;
  return Object.freeze(l.sort((a, b) => parRang(a) - parRang(b)));
}


/**
 * Chaque écriture contrôlée d'une application à clé a ses champs fermés (relecture de sécurité de S2a) : sans eux, tout champ
 * hors des textes contrôlés partirait sans contrôle (commun/ecritures.ts, hors), un statut publié ou un auteur choisi. Sur la
 * voie du fournisseur de connexions (HubSpot), les autres champs restent ouverts, comme avant S2a. Sinon le clone, le relais
 * et le Worker d'applications ne démarrent pas.
 */
export function ecrituresCleFermees(
  applications: readonly ApplicationCle[],
  ecritures: Readonly<Record<string, Readonly<Record<string, unknown>>>> = ECRITURES_CONTROLEES,
  fermes: Readonly<Record<string, Readonly<Record<string, unknown>>>> = CHAMPS_FERMES,
): void {
  for (const a of applications) {
    if (!Object.hasOwn(ecritures, a.id)) continue;
    for (const outil of Object.keys(ecritures[a.id]))
      if (!Object.hasOwn(fermes, a.id) || !Object.hasOwn(fermes[a.id], outil))
        throw new ApplicationsInvalides(`${a.id}.json, ecritures_controlees, ${outil} : application à clé sans champs fermés pour cet outil`);
  }
}

/** La clé d'un titulaire pour une application : la valeur de chaque champ. Jamais journalisée, jamais vue du modèle. */
export type Cle = Record<string, string>;

/** La forme d'une clé quand l'éditeur n'en publie pas : de 8 à 500 lettres, chiffres, « _ » ou « - ». */
export const FORME_COMMUNE = /^[A-Za-z0-9_-]{8,500}$/;

/**
 * Ce que toute valeur de clé respecte, quelle que soit sa forme : des lettres, des chiffres et « _ - . : », 2 000 au plus.
 * Rien qui s'échappe dans un texte (guillemet, barre oblique inverse, espace, retour à la ligne) : la clé se retrouve alors
 * telle quelle dans un message, où sansCle (applications/src/moteur.ts) la masque.
 */
const SURE = /^[A-Za-z0-9_.:-]{1,2000}$/;

/**
 * L'identifiant de connexion d'un compte (sorte « identifiant ») : un e-mail, ou un nom de connexion sans domaine
 * (« admin »). Des lettres, des chiffres, « . _ + - », un seul « @ » suivi d'un domaine ; ni espace, ni guillemet, ni barre
 * oblique inverse. 254 caractères au plus.
 */
const IDENTIFIANT = /^(?=.{1,254}$)[A-Za-z0-9._+-]+(@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+)?$/;
/**
 * Le même, avec des espaces ASCII à l'intérieur de la partie avant « @ » (ChampCle.espaces) : jamais au bord (le trim de
 * cleNormalisee les ôte), jamais « : » (il couperait « identifiant:mot de passe » en Basic), ni tabulation, ni caractère de
 * contrôle, ni espace insécable. 254 caractères au plus.
 */
const IDENTIFIANT_ESPACES = /^(?=.{1,254}$)[A-Za-z0-9._+-]+( +[A-Za-z0-9._+-]+)*(@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+)?$/;

/**
 * Les suffixes refusés dans l'adresse d'un service : les noms qui ne sont pas publics (RFC 6761, 6762, 8375 et l'usage) et
 * les domaines de MEGGA et de ses Workers, que le Worker d'applications ne doit jamais joindre au nom d'un titulaire.
 */
const SUFFIXES_REFUSES = [
  "localhost", "local", "localdomain", "internal", "intranet", "private", "corp", "lan", "home", "arpa", "test", "example",
  "invalid", "onion", "megga.ai", "megga.dev", "megga.sh", "workers.dev",
];

/** Un nom d'hôte public : des étiquettes de lettres, de chiffres et de tirets, au moins un point, un domaine final en lettres. */
const HOTE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * L'adresse d'un service donnée par le titulaire (sorte « adresse ») : rendue sous une forme sûre, « https://hôte » suivi
 * d'un chemin éventuel, sans barre finale ; null si elle n'est pas acceptée. Une fonction pure, appelée par cleValide (refus
 * avant tout appel), par le relais et par le Worker d'applications (deuxième contrôle, puis l'hôte permis de l'appel).
 *
 * Acceptée : https seulement, sans identifiants (« user:pass@ »), sans port (443, le port par défaut), sans requête ni
 * fragment. Le chemin, des segments de lettres, chiffres et « . _ ~ - », jamais « . » ni « .. » seuls. L'hôte : un nom public
 * (au moins un point, un domaine final en lettres, donc jamais une adresse IP, en quelque écriture que ce soit), en ASCII,
 * sans étiquette punycode (« xn-- »), hors des suffixes de SUFFIXES_REFUSES. 300 caractères au plus.
 *
 * Limite : un nom public qui pointe vers une adresse privée n'est pas vu ici (le DNS n'est pas lu).
 */
export function adresseSure(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 300) return null;
  const m = /^https:\/\/([A-Za-z0-9.-]+)((?:\/[A-Za-z0-9._~-]+)*)\/?$/.exec(v);
  if (!m) return null;
  const hote = m[1].toLowerCase();
  const chemin = m[2];
  if (!HOTE.test(hote)) return null;
  const etiquettes = hote.split(".");
  if (etiquettes.some((e) => e.startsWith("xn--"))) return null;
  if (SUFFIXES_REFUSES.some((s) => hote === s || hote.endsWith(`.${s}`))) return null;
  if (chemin.split("/").some((s) => s === "." || s === "..")) return null;
  return `https://${hote}${chemin}`;
}

/** Deux hôtes qui ne diffèrent que par un « www. » en tête de l'un (« exemple.ch » et « www.exemple.ch »). */
const hotesJumeaux = (a: string, b: string) => (b === `www.${a}` && !a.startsWith("www.")) || (a === `www.${b}` && !b.startsWith("www."));

/**
 * Deux adresses sûres du même site à « www. » près (26.8) : chacune telle qu'adresseSure la rend, le même chemin, et des
 * hôtes jumeaux. Le relais et l'instance n'acceptent une adresse adoptée par le Worker d'applications qu'ainsi.
 */
export function adressesJumelles(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string" || adresseSure(a) !== a || adresseSure(b) !== b) return false;
  const x = new URL(a);
  const y = new URL(b);
  return x.pathname === y.pathname && hotesJumeaux(x.hostname, y.hostname);
}

/**
 * L'adresse adoptée après une redirection (26.8) : le site répond à `demandee` (une requête faite sur `adresse`) par une
 * redirection vers la même adresse à « www. » près, en https, sans port ni identifiants, au même chemin et à la même requête.
 * Rendue : `adresse` refaite sur l'autre hôte, contrôlée de nouveau par adresseSure ; null pour toute autre redirection (un
 * autre hôte, un autre chemin, http, une adresse relative). Une fonction pure : elle ne suit rien.
 */
export function adresseJumelle(adresse: string, demandee: string, lieu: string | null | undefined): string | null {
  if (!lieu || adresseSure(adresse) !== adresse) return null;
  let d: URL;
  let l: URL;
  try {
    d = new URL(demandee);
    l = new URL(lieu, d);
  } catch {
    return null;
  }
  const a = new URL(adresse);
  if (d.hostname !== a.hostname || l.protocol !== "https:" || l.port || l.username || l.password || l.hash) return null;
  if (l.pathname !== d.pathname || l.search !== d.search || !hotesJumeaux(d.hostname, l.hostname)) return null;
  const adoptee = adresseSure(`https://${l.hostname}${a.pathname === "/" ? "" : a.pathname}`);
  return adoptee !== null && adressesJumelles(adresse, adoptee) ? adoptee : null;
}

/** La forme d'un nom de modèle Odoo : des minuscules, des chiffres, « _ », séparés par des points. 128 caractères au plus. */
const NOM_MODELE = /^(?=.{1,128}$)[a-z0-9_]+(\.[a-z0-9_]+)*$/;

/** Un nom de modèle dans une liste de ApplicationCle.modeles : une entrée finie par « * » vaut tout ce qui commence par ce qui la précède. */
const dansListe = (liste: readonly string[], v: string) => liste.some((r) => (r.endsWith("*") ? v.startsWith(r.slice(0, -1)) : v === r));

/**
 * Un nom de modèle que le modèle de langue peut viser (ApplicationCle.modeles) : de la forme d'un nom de modèle, hors des
 * modèles refusés ; un modèle en lecture seule ou jamais écrit, seulement pour une lecture (`lecture` : une action marquée
 * lecture ou recherche).
 */
export function modelePermis(a: ApplicationCle, v: unknown, lecture: boolean): boolean {
  if (!a.modeles) return true;
  if (typeof v !== "string" || !NOM_MODELE.test(v) || dansListe(a.modeles.refuses, v)) return false;
  return lecture || (!dansListe(a.modeles.lectureSeule ?? [], v) && !dansListe(a.modeles.jamaisEcrits ?? [], v));
}

/**
 * Un modèle qu'une valeur d'écriture peut lier (applications/src/valeurs.ts) : de la forme d'un nom de modèle, hors des
 * modèles refusés et en lecture seule. Un modèle jamais écrit se lie, sans y créer ni y modifier de ligne.
 */
export function modeleLiable(a: ApplicationCle, v: unknown): boolean {
  if (!a.modeles) return true;
  if (typeof v !== "string" || !NOM_MODELE.test(v) || dansListe(a.modeles.refuses, v)) return false;
  return !dansListe(a.modeles.lectureSeule ?? [], v);
}

/** L'hôte d'une adresse sûre (adresseSure), ou null. */
export function hoteSur(v: unknown): string | null {
  const a = adresseSure(v);
  return a === null ? null : new URL(a).hostname;
}

/**
 * Les hôtes qu'un appel avec cette clé peut joindre : ceux de l'application, plus celui de l'adresse de la clé (hoteDe).
 * null si l'adresse de la clé n'est pas sûre. Rien d'autre : ni l'hôte d'un autre titulaire, ni celui d'un appel précédent.
 */
export function hotesDeLaCle(a: ApplicationCle, cle: Cle): ReadonlySet<string> | null {
  const l = new Set(a.hotes);
  if (a.hoteDe) {
    const h = hoteSur(cle[a.hoteDe]);
    if (h === null) return null;
    l.add(h);
  }
  return l;
}

/**
 * La clé telle que l'instance la garde (brancherCle), avant cleValide et avant l'enregistrement : chaque champ de
 * l'application ôté des blancs du début et de la fin (26.8, une clé collée avec son retour à la ligne) ; les espaces ASCII
 * ôtées partout des seuls champs qui le demandent (ChampCle.sansEspaces, le mot de passe d'application de WordPress) ; les
 * champs déduits posés (ChampCle.deduit, le plan DeepL), à la place de toute valeur reçue. Rien d'autre ne change : un
 * champ de trop ou une clé qui n'est pas un objet restent tels quels, et cleValide en juge. Le relais et le Worker
 * d'applications ne normalisent rien : une clé qui leur arrive avec une espace est refusée.
 */
export function cleNormalisee(a: ApplicationCle, cle: unknown): unknown {
  if (!cle || typeof cle !== "object" || Array.isArray(cle)) return cle;
  const c: Record<string, unknown> = { ...(cle as Record<string, unknown>) };
  for (const x of a.champs) {
    const v = c[x.nom];
    if (typeof v === "string") c[x.nom] = x.sansEspaces ? v.trim().replaceAll(" ", "") : v.trim();
  }
  for (const x of a.champs) if (x.deduit) c[x.nom] = x.deduit(c);
  return c;
}

/**
 * Une clé bien formée pour cette application : exactement ses champs, chacun dans les lettres de SURE et de la forme que son
 * champ demande (ou dans sa liste de valeurs). Un champ secret a au moins 8 caractères : sansCle ne masque pas plus court. Un
 * champ d'une autre sorte suit sa propre règle (adresseSure, IDENTIFIANT), hors de SURE, et n'est jamais secret.
 */
export function cleValide(a: ApplicationCle, cle: unknown): cle is Cle {
  if (!cle || typeof cle !== "object" || Array.isArray(cle)) return false;
  const c = cle as Record<string, unknown>;
  if (Object.keys(c).length !== a.champs.length) return false;
  return a.champs.every((x) => {
    const v = c[x.nom];
    if (typeof v !== "string") return false;
    if (x.sorte === "adresse") return !x.secret && adresseSure(v) !== null;
    if (x.sorte === "identifiant") return !x.secret && (x.espaces ? IDENTIFIANT_ESPACES : IDENTIFIANT).test(v);
    if (!SURE.test(v)) return false;
    if (x.secret && v.length < 8) return false;
    return x.valeurs ? x.valeurs.includes(v) : (x.forme ?? FORME_COMMUNE).test(v);
  });
}

/** Un fichier à déposer : l'écriture qui le portera, la clé, son type et ses octets. */
export type DepotFichier = { application: string; action: string; cle: Cle; type: string; octets: Uint8Array };
/** Ce que l'application en a dit : l'identifiant du fichier, ou pourquoi elle n'en veut pas. Toute autre réponse est une erreur. */
export type IssueDepot = { fichier: string } | { refus: RefusDepot };
export type RefusDepot = "illisible" | "type" | "poids";
/** Les types d'un fichier déposé, et la forme de l'identifiant rendu. */
export const TYPES_DEPOT: readonly string[] = Object.freeze(["image/jpeg", "image/png"]);
export const IDENTIFIANT_FICHIER = /^[A-Za-z0-9_-]{8,80}$/;
/** Un dépôt que l'application déclare, à sa taille et à son type : contrôlé par l'instance, le relais et le Worker d'applications. */
export function depotPermis(a: ApplicationCle, d: { action: string; type: string; octets: unknown }): boolean {
  const r = a.depots && Object.hasOwn(a.depots, d.action) ? a.depots[d.action] : undefined;
  return !!r && TYPES_DEPOT.includes(d.type) && d.octets instanceof Uint8Array && d.octets.byteLength > 0 && d.octets.byteLength <= r.octets;
}

/** Ce qu'un Worker d'applications sait faire, par RPC ; seul le relais l'appelle. */
export interface ApplicationsRpc {
  /** Les actions d'une application, prêtes pour le sas : nom, description, schéma, marques de lecture ou de destruction. */
  outils(d: { application: string }): Promise<{ outils: OutilTiers[] }>;
  /**
   * La clé est-elle acceptée par l'application ? Rien d'autre ne revient : ni message, ni compte. `adresse` : pour une
   * application à page d'accord (WordPress, WooCommerce), l'adresse du site adoptée après une redirection à « www. » près
   * (adresseJumelle), quand la clé y est acceptée ; l'instance la garde à la place de celle donnée.
   */
  verifier(d: { application: string; cle: Cle }): Promise<{ valide: boolean; adresse?: string }>;
  /**
   * La page d'accord de l'éditeur sur ce site (26.8, une application marquée `accord`) : son adresse, lue sur le site, ou null
   * s'il ne l'offre pas. Seul l'hôte de l'adresse est joint ; une seule redirection est suivie, vers la même adresse à
   * « www. » près (adresseJumelle), dans un second appel à ce seul hôte : `adresse` est alors l'adresse adoptée.
   */
  accord(d: { application: string; adresse: string }): Promise<{ point: string | null; adresse?: string }>;
  /** Faire une action avec la clé du titulaire. `oui` : pour une écriture d'une application qui l'exige (exigeOui), elle seule. */
  executer(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown>; oui?: string }): Promise<ReponseTiers>;
  /**
   * Déposer un fichier chez l'application, pour une écriture qui en porte (ApplicationCle.depots), sur l'hôte de la clé. Il n'y
   * est rattaché à rien : seule l'écriture, avec son « oui », le fait.
   */
  deposer(d: DepotFichier): Promise<IssueDepot>;
  /** Les avis de licence des intégrations portées, tels que leurs licences les demandent. */
  licences(): Promise<string>;
}

/**
 * Le catalogue des applications à clé. Une application n'y entre qu'avec son intégration dans un Worker d'applications.
 * Bâti en fin de module : tableCle lit adresseSure, et ses constantes, plus haut.
 */
export const APPLICATIONS_CLE: readonly ApplicationCle[] = tableCle(APPLICATIONS);

/** La forme de l'identifiant du « oui » (ApplicationCle.exigeOui), contrôlée par le relais et par le Worker. */
export const IDENTIFIANT_OUI = /^[A-Za-z0-9_-]{16,80}$/;

export const applicationCle = (id: string): ApplicationCle | undefined => APPLICATIONS_CLE.find((a) => a.id === id);
ecrituresCleFermees(APPLICATIONS_CLE);
