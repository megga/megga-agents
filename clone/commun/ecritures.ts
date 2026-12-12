// Les écritures contrôlées (W11, choix de Julien du 12.12.2026) : pour chaque application de la table, les outils qui écrivent
// un texte et, pour chacun, ses champs de texte, chacun avec sa conversion (commun/html-restreint.ts). Un titre et un article
// WordPress sont réécrits en HTML par notre code : un administrateur WordPress garde, avec son mot de passe d'application, le
// droit d'écrire du HTML brut. L'objet et le message d'un document à signer restent du texte simple. Dans chaque cas, un lien
// que le titulaire n'a pas écrit tel quel fait tout refuser.
//
// Une application de la table est fermée : une écriture de la table des gestes n'y appelle qu'un outil d'ici, et ses textes
// libres n'y vont qu'aux champs contrôlés (commun/gestes.ts, lireGeste). Un outil sans champ contrôlé n'écrit aucun texte
// libre (le nom d'un document à signer est tapé par le titulaire).
//
// Les quatre écritures WordPress sont fermées aussi pour le reste de leurs champs (CHAMPS_FERMES) : seuls partent, sans
// conversion, ceux dont la valeur n'est pas un texte libre (un statut, une date, un slug, un identifiant entier, un booléen, le
// choix d'une liste), chacun à sa forme. Tout autre champ (« acf », un objet libre ; « meta » ; ce que l'intégration ajouterait
// demain) fait refuser l'appel. Les champs d'un document à signer qui ne sont pas des textes de l'e-mail (« fields » et
// « tokens » d'un document créé depuis un modèle) ne sont pas fermés : ils finissent dans un document, jamais dans une page
// web, et l'écriture reste proposée au titulaire.
//
// ecritureControlee est la seule couture : elle prend les arguments qui partiraient vers l'outil et les rend convertis, ou le
// refus. Elle ne lit rien, n'écrit rien et ne décide pas d'où vient le texte du titulaire : le sas l'appelle, une seule fois,
// avant toute proposition (src/titulaire/tiers.ts, ecritureDuSas ; choix de Julien du 12.12.2026, « dans le sas »).

import { articleEnHtml, texteSimple, titreEnHtml } from "./html-restreint";

/** La conversion d'un champ : un titre ou un article en HTML, ou un texte simple contrôlé. */
export type Conversion = "titre" | "article" | "texte";

/** Les champs d'un titre, d'un article ou d'une page WordPress : le titre, le corps et l'extrait. */
const CONTENU_WORDPRESS = Object.freeze({ title: "titre", content: "article", excerpt: "article" } as const);
/** L'objet et le message de l'e-mail qu'envoie PandaDoc. */
const COURRIEL_PANDADOC = Object.freeze({ subject: "texte", message: "texte" } as const);

/** La forme d'une valeur qui part sans conversion (W11) : elle ne peut porter ni balise, ni lien, ni texte libre. */
type Forme = (v: unknown) => boolean;
/** Un identifiant WordPress : un entier positif ou nul (la piece : requireWholeNumber ; WordPress : « integer »). */
const IDENTIFIANT: Forme = (v) => Number.isInteger(v) && (v as number) >= 0;
/** Le rang d'une page parmi ses sœurs : un entier (la piece et WordPress : « integer »). */
const RANG: Forme = (v) => Number.isInteger(v) && Math.abs(v as number) <= 1_000_000;
/** Des catégories ou des étiquettes : au plus 100 identifiants, entiers ou chiffres (la piece : parseIdList ; WordPress : « integer »). */
const IDENTIFIANTS: Forme = (v) => Array.isArray(v) && v.length <= 100 && v.every((x) => (Number.isInteger(x) && x > 0) || (typeof x === "string" && /^[1-9][0-9]{0,9}$/.test(x)));
/** Le choix d'une liste fermée, tel que la piece le propose (WordPress le relit contre la sienne : « enum »). */
const CHOIX = (...valeurs: string[]): Forme => (v) => typeof v === "string" && valeurs.includes(v);
/** Une date ISO 8601 (WordPress : « date-time ») ; jamais une autre écriture. */
const DATE: Forme = (v) => typeof v === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})?$/.test(v);
/** Un slug : lettres, chiffres, « - » et « _ », 200 signes au plus (WordPress le repasse par sanitize_title). */
const SLUG: Forme = (v) => typeof v === "string" && /^[\p{L}\p{N}_-]{1,200}$/u.test(v);

/** Les champs communs d'un article et d'une page (la piece, contentProps), hors des textes convertis. */
const FERMES_CONTENU = {
  status: CHOIX("publish", "draft", "pending", "private", "future"),
  date: DATE,
  slug: SLUG,
  featured_media: IDENTIFIANT,
  author: IDENTIFIANT,
  comment_status: CHOIX("open", "closed"),
  ping_status: CHOIX("open", "closed"),
};
/** Ceux d'un article seul (la piece, postOnlyProps), sans « acf ». */
const FERMES_ARTICLE = Object.freeze({
  ...FERMES_CONTENU,
  categories: IDENTIFIANTS,
  tags: IDENTIFIANTS,
  sticky: CHOIX("true", "false"),
  format: CHOIX("standard", "aside", "chat", "gallery", "link", "image", "quote", "status", "video", "audio"),
});
/** Ceux d'une page seule (la piece, pageOnlyProps). */
const FERMES_PAGE = Object.freeze({ ...FERMES_CONTENU, parent: IDENTIFIANT, menu_order: RANG });

/**
 * Les champs qui partent sans conversion, par outil fermé (W11) : relevés dans la piece (@activepieces/piece-wordpress 0.9.6,
 * contentProps, postOnlyProps, pageOnlyProps, buildContentBody) et dans le schéma de l'API REST de WordPress, qui relit chacun
 * (« enum », « integer », « date-time », sanitize_title pour le slug). Un outil absent d'ici n'est pas fermé.
 */
export const CHAMPS_FERMES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, Forme>>>>>> = Object.freeze({
  wordpress: Object.freeze({
    create_blog_post: FERMES_ARTICLE,
    update_blog_post: Object.freeze({ ...FERMES_ARTICLE, post_id: IDENTIFIANT }),
    create_site_page: FERMES_PAGE,
    update_page: Object.freeze({ ...FERMES_PAGE, page_id: IDENTIFIANT }),
  }),
});

/** Les champs fermés d'un outil, ou undefined s'il n'est pas fermé. */
export function champsFermes(application: string, outil: string): Readonly<Record<string, Forme>> | undefined {
  if (!Object.hasOwn(CHAMPS_FERMES, application)) return undefined;
  const a = CHAMPS_FERMES[application];
  return Object.hasOwn(a, outil) ? a[outil] : undefined;
}

/** Une valeur fermée bien formée ; null et « » ne portent rien (la piece les laisse de côté). */
export function valeurFermee(application: string, outil: string, champ: string, v: unknown): boolean {
  const f = champsFermes(application, outil);
  return !!f && Object.hasOwn(f, champ) && (v === null || v === "" || f[champ](v));
}

export const ECRITURES_CONTROLEES: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, Conversion>>>>>> = Object.freeze({
  wordpress: Object.freeze({
    create_blog_post: CONTENU_WORDPRESS,
    update_blog_post: CONTENU_WORDPRESS,
    create_site_page: CONTENU_WORDPRESS,
    update_page: CONTENU_WORDPRESS,
  }),
  pandadoc: Object.freeze({
    create_document_from_template: Object.freeze({}),
    send_document: COURRIEL_PANDADOC,
    send_document_reminder: COURRIEL_PANDADOC,
  }),
});

/** Les champs contrôlés d'un outil, ou undefined si l'application ou l'outil n'est pas dans la table. */
export function champsControles(application: string, outil: string): Readonly<Record<string, Conversion>> | undefined {
  if (!Object.hasOwn(ECRITURES_CONTROLEES, application)) return undefined;
  const a = ECRITURES_CONTROLEES[application];
  return Object.hasOwn(a, outil) ? a[outil] : undefined;
}

export type EcritureControlee = Readonly<{ args: Record<string, unknown> }> | Readonly<{ refus: string; raison: string; champ: string }>;

/**
 * Les arguments d'un appel, leurs champs contrôlés convertis (W11), ou le refus du premier qui ne passe pas, avec son champ.
 * Hors de la table, ou un champ absent : rien ne change. Un champ présent qui n'est pas une chaîne est refusé (« vide »). Pour
 * un outil fermé (CHAMPS_FERMES), un champ ni contrôlé ni fermé est refusé (« champ »), une valeur fermée mal formée aussi
 * (« forme »), avant toute conversion.
 * `titulaire` : ce que le titulaire a écrit exactement (une chaîne, ou une liste de chaînes), seule source des liens
 * permis ; sans lui, tout lien fait refuser. Les arguments reçus ne sont jamais modifiés : un nouvel objet est rendu.
 */
export function ecritureControlee(application: string, outil: string, args: Record<string, unknown>, titulaire: unknown): EcritureControlee {
  const champs = champsControles(application, outil);
  if (!champs) return { args };
  const fermes = champsFermes(application, outil);
  if (fermes)
    for (const [champ, v] of Object.entries(args)) {
      if (Object.hasOwn(champs, champ)) continue;
      if (!Object.hasOwn(fermes, champ)) return { refus: "champ", raison: "champ hors de la liste fermée", champ };
      if (!valeurFermee(application, outil, champ, v)) return { refus: "forme", raison: "valeur hors de sa forme", champ };
    }
  const sortie: Record<string, unknown> = { ...args };
  for (const [champ, conversion] of Object.entries(champs)) {
    if (!Object.hasOwn(args, champ)) continue;
    const v = args[champ] as string;
    if (conversion === "texte") {
      const r = texteSimple(v, titulaire);
      if ("refus" in r) return { refus: r.refus, raison: r.raison, champ };
      sortie[champ] = r.texte;
    } else {
      const r = conversion === "titre" ? titreEnHtml(v, titulaire) : articleEnHtml(v, titulaire);
      if ("refus" in r) return { refus: r.refus, raison: r.raison, champ };
      sortie[champ] = r.html;
    }
  }
  return { args: sortie };
}

/** Nos échappements (commun/html-restreint.ts), défaits pour la lecture : ceux-là seuls. */
const LUS: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#91;": "[", "&#93;": "]" };

/**
 * Les arguments d'un appel déjà converti, chaque titre et chaque article lus comme un texte : sans balise, nos échappements
 * défaits. Pour les règles du titulaire et le filtre des données, qui jugent aussi ce qu'il lirait (« l'offre », jamais
 * « l&#39;offre ») : jamais envoyés. Hors de la table : undefined.
 */
export function ecritureLue(application: string, outil: string, args: Record<string, unknown>): Record<string, unknown> | undefined {
  const champs = champsControles(application, outil);
  if (!champs) return undefined;
  const lue: Record<string, unknown> = { ...args };
  for (const [champ, conversion] of Object.entries(champs))
    if (conversion !== "texte" && typeof lue[champ] === "string")
      lue[champ] = (lue[champ] as string).replace(/<[^>]*>/g, " ").replace(/&(?:amp|lt|gt|quot|#39|#91|#93);/g, (x) => LUS[x]);
  return lue;
}
