// L'onboarding K du clone (pré-production validée par Julien le 20.12.2026 ; lot O3) : les écrans posés un par un avant le
// logiciel, et les réponses gardées dans le navigateur jusqu'au portrait (décision C de Julien du 30.11.2026), puis envoyées
// au clone en une fois. Des fonctions pures, sans React : l'écran les suit, les essais les vérifient.

/** Les huit mascottes de la toile, dans l'ordre de l'écran « Votre clone » ; sans prénom donné, le clone porte son nom. */
export const MASCOTTES = ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"] as const;
export type Mascotte = (typeof MASCOTTES)[number];

/**
 * Les écrans de l'onboarding K (Julien, 19-20.12.2026 ; pré-production) après l'inscription, dans l'ordre : la présentation du
 * clone (Thomas, 30.12.2026 ; aucune réponse, elle n'est pas une étape de la liste), votre métier, vos
 * outils, votre clone (et son avatar, une sous-adresse de « Votre clone »), ses limites, puis le portrait et la construction
 * (`portrait`), que suit « Votre essai » (lot O6) ou le logiciel. Chaque écran a son nom, et son adresse
 * (/clone/premiers-pas/metier…).
 */
export const ETAPES = ["presentation", "metier", "outils", "clone", "avatar", "limites", "portrait"] as const;
export type Etape = (typeof ETAPES)[number];
/**
 * La version des réponses gardées : 3 depuis le lot O3 (les numéros de l'onboarding K dans `passees`, plus de corvées ni
 * d'écriture). La version 2 (lot O1) et l'ancien parcours (sans version) se relisent, leurs numéros ramenés à ceux de K.
 */
export const VERSION = 3;

/** Les numéros des écrans qui se passent, tels que `passees` et la porte les connaissent (contrat O3 : 3, 4, 6). */
export const NUMEROS = { metier: 3, outils: 4, limites: 6 } as const;
const PASSABLES: readonly number[] = Object.values(NUMEROS);
/** Les numéros de l'ancien parcours (et de la version 2) : 2 le travail, 4 les outils, 6 les règles ; 3 et 5 n'existent plus. */
const ANCIENS: Record<number, number> = { 2: NUMEROS.metier, 4: NUMEROS.outils, 6: NUMEROS.limites };

/** Les limites de l'écran « Ses limites », par leurs codes ; les trois premières sont les protections, toujours cochées. */
export const REGLES = ["envoyer_message", "payer", "supprimer", "accepter_rdv", "parler_tarifs", "repondre_week_end"] as const;
export type Regle = (typeof REGLES)[number];
/** Envoyer, payer, supprimer attendent votre accord : cochées et fixes, gardées quand on passe l'écran. */
export const LIMITES_SURES: readonly Regle[] = ["envoyer_message", "payer", "supprimer"];

/**
 * Les familles de l'écran « Vos outils » (pré-production, FAMILLES), par les identifiants du catalogue des intégrations ;
 * « Toutes » montre tout le catalogue.
 */
export const FAMILLES = {
  messages: ["gmail", "outlook", "slack", "microsoft_teams", "whatsapp", "telegram", "discord", "intercom", "zendesk", "brevo", "mailchimp"],
  agenda: ["googlecalendar", "calendly", "cal", "zoom", "googlemeet", "microsoft_teams", "calendarhero", "zoho_calendar"],
  fichiers: ["googledrive", "one_drive", "dropbox", "box", "notion", "googledocs", "googlesheets", "airtable", "smartsheet", "docusign", "canva", "figma"],
  ventes: ["hubspot", "salesforce", "pipedrive", "shopify", "mailchimp", "brevo", "typeform", "webflow", "intercom"],
  compta: ["stripe", "quickbooks", "xero", "paypal", "square", "wise", "airwallex"],
  reseaux: ["instagram", "linkedin", "facebook", "youtube", "tiktok", "pinterest", "twitter", "reddit"],
  organisation: ["trello", "asana", "jira", "clickup", "todoist", "linear", "monday", "notion", "github"],
} as const;
export type FamilleOutils = keyof typeof FAMILLES;
/** La première famille (« Pour vous ») : la liste de la toile, rien n'y est coché d'avance. */
export const POUR_VOUS: readonly string[] = Object.freeze(["gmail", "googlecalendar", "notion", "stripe", "figma", "googledrive", "whatsapp", "instagram", "linkedin", "canva", "dropbox", "trello", "calendly", "zoom", "quickbooks", "docusign"]);

/**
 * Les limites que des outils rendent possibles (pré-production, REGLES) : accepter un rendez-vous avec un agenda, parler des
 * tarifs avec un outil de ventes ou de compta, répondre le week-end avec une messagerie. Les protections n'en dépendent pas.
 */
export const REGLES_DES_FAMILLES: Readonly<Partial<Record<Regle, readonly FamilleOutils[]>>> = Object.freeze({
  accepter_rdv: ["agenda"],
  parler_tarifs: ["ventes", "compta"],
  repondre_week_end: ["messages"],
});
/** Les familles où l'on trouve ces outils. */
export function famillesDe(outils: readonly string[]): Set<FamilleOutils> {
  return new Set((Object.keys(FAMILLES) as FamilleOutils[]).filter((f) => (FAMILLES[f] as readonly string[]).some((s) => outils.includes(s))));
}
/** Les limites proposées à l'écran « Ses limites », dans l'ordre : les protections, puis celles que les outils rendent possibles. */
export function reglesProposees(outils: readonly string[]): Regle[] {
  const f = famillesDe(outils);
  return REGLES.filter((r) => LIMITES_SURES.includes(r) || (REGLES_DES_FAMILLES[r] ?? []).some((x) => f.has(x)));
}
/** Les limites gardées, ramenées à celles qui sont proposées : les protections toujours, une règle plus proposée en sort. */
export function reglesGardees(regles: readonly Regle[], outils: readonly string[]): Regle[] {
  const p = reglesProposees(outils);
  return p.filter((r) => LIMITES_SURES.includes(r) || regles.includes(r));
}
/** Un outil coché, ou décoché : les limites suivent les outils. */
export function basculerOutil(r: Reponses, s: string): Reponses {
  const outils = r.outils.includes(s) ? r.outils.filter((x) => x !== s) : [...r.outils, s];
  return { ...r, outils, regles: reglesGardees(r.regles, outils) };
}

/** Un nombre écrit avec l'insécable des milliers, le même partout (Safari écrit 1'841 en fr-CH). */
export function milliers(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
}

/** Une recherche sans accents, sans majuscules, sans espaces ni signes : « quick books » trouve QuickBooks. */
export const compacte = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

/**
 * Les intégrations qui répondent à une recherche, par leur nom ou leur identifiant : « quick books » trouve QuickBooks, et
 * une adresse se lit sans son domaine (« monday.com », « www.cal.com/rdv » trouvent Monday et Cal).
 */
export function chercher<T extends { n: string; s: string }>(liste: readonly T[], q: string): T[] {
  const nom = q.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/\.[a-z]{2,6}$/, "");
  const cherche = compacte(nom);
  if (!cherche) return [];
  // Le nom exact d'abord, puis les noms qui commencent par la recherche, puis le reste, chacun dans l'ordre du catalogue :
  // « gmail » donne Gmail avant Bigmailer.
  const rang = (e: T) => {
    const n = compacte(e.n);
    return n === cherche ? 0 : n.startsWith(cherche) ? 1 : n.includes(cherche) || compacte(e.s).includes(cherche) ? 2 : 3;
  };
  return liste
    .map((e, i) => ({ e, i, r: rang(e) }))
    .filter((x) => x.r < 3)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e);
}

/** Le clone choisi : une mascotte, ou un avatar importé (son prénom est `nom`, le même champ que celui des mascottes). */
export type CloneChoisi = { mascotte: Mascotte } | { avatar: true };

export type Reponses = {
  /** L'écran où reprendre (le dernier ouvert). */
  etape: Etape;
  /** Rien tant qu'aucune mascotte ni aucun avatar n'est choisi (rien n'est coché d'avance). */
  clone: CloneChoisi | null;
  /** « Son prénom », le même champ à l'écran « Votre clone » et à celui de l'avatar : facultatif pour une mascotte. */
  nom: string;
  travail: string;
  /** Les intégrations cochées à l'écran « Vos outils » : leurs identifiants dans le catalogue (gmail, notion…). */
  outils: string[];
  /** Les limites gardées : les protections toujours, puis celles que les outils rendent possibles (reglesGardees). */
  regles: Regle[];
  regleAutre: string;
  /** Les écrans passés (NUMEROS : 3, 4, 6). */
  passees: number[];
  /** Les réponses parties au clone : plus de retour aux questions. */
  envoye: boolean;
};

/** Les longueurs gardées au plus : les mêmes que celles que le clone accepte. */
export const LIMITES = { nom: 40, travail: 2000, autre: 500, outils: 100 } as const;

/**
 * Le prénom du clone, que la porte garde comme le nom sous lequel il se présente : des lettres (et leurs signes), l'espace,
 * l'apostrophe et le trait d'union, 40 au plus (la règle de la porte). Tapé sur un téléphone, l'apostrophe typographique
 * devient la droite.
 */
export const PRENOM_CLONE = /^[\p{L}][\p{L}\p{M}' -]{0,39}$/u;
export const prenomNormal = (t: string) => t.normalize("NFC").replace(/[’‘ʼ]/g, "'").trim();
/** Le prénom saisi, s'il est accepté ; null s'il est vide ; false s'il est refusé (le refus se dit sous le champ). */
export function prenomDuClone(nom: string): string | null | false {
  const p = prenomNormal(nom);
  return !p ? null : PRENOM_CLONE.test(p) ? p : false;
}
/** Le clone peut-il partir ? Une mascotte (prénom vide ou accepté), ou un avatar avec un prénom accepté. */
export function clonePret(r: Pick<Reponses, "clone" | "nom">): boolean {
  const p = prenomDuClone(r.nom);
  if (!r.clone || p === false) return false;
  return "mascotte" in r.clone || p !== null;
}
/** Le nom du clone : le prénom donné, sinon celui de sa mascotte ; vide sans clone. */
export function nomDuClone(r: Pick<Reponses, "clone" | "nom">): string {
  const p = prenomDuClone(r.nom);
  if (p) return p;
  return r.clone && "mascotte" in r.clone ? r.clone.mascotte : "";
}

/** Les réponses de départ : rien de choisi, rien de coché d'avance sauf les trois protections. */
export function vides(): Reponses {
  return { etape: "presentation", clone: null, nom: "", travail: "", outils: [], regles: [...LIMITES_SURES], regleAutre: "", passees: [], envoye: false };
}

const estEtape = (v: unknown): v is Etape => typeof v === "string" && (ETAPES as readonly string[]).includes(v);
const estMascotte = (v: unknown): v is Mascotte => typeof v === "string" && (MASCOTTES as readonly string[]).includes(v);
const texte = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** Un identifiant d'intégration du catalogue : des minuscules, des chiffres et des soulignés. */
export const ID_OUTIL = /^[a-z0-9_]{1,60}$/;

/** Une étape nommée (la réponse d'un refus de la route), si c'en est une. */
export function etapeDe(v: string | null | undefined): Etape | null {
  return estEtape(v) ? v : null;
}

/** L'adresse d'un écran : le portrait garde la sienne pendant la construction ; l'avatar est sous « Votre clone ». */
export const BASE_PREMIERS_PAS = "/clone/premiers-pas";
export function adresseDe(e: Etape): string {
  const bout = e === "avatar" ? "clone/avatar" : e;
  return `${BASE_PREMIERS_PAS}/${bout}`;
}

/**
 * L'écran que nomme une adresse (/clone/premiers-pas/outils) ; null pour l'adresse seule (on reprend là où l'on s'était
 * arrêté) ou une adresse inconnue.
 */
export function etapeDeLAdresse(chemin: string | null | undefined): Etape | null {
  if (!chemin?.startsWith(BASE_PREMIERS_PAS)) return null;
  const bouts = chemin.slice(BASE_PREMIERS_PAS.length).split("/").filter(Boolean);
  if (bouts.length === 2 && bouts[0] === "clone" && bouts[1] === "avatar") return "avatar";
  if (bouts.length !== 1) return null;
  const e = bouts[0];
  return e === "presentation" || e === "metier" || e === "outils" || e === "clone" || e === "limites" || e === "portrait" ? e : null;
}

/** L'écran d'après l'envoi : la construction, à l'adresse du portrait. */
export const apresEnvoi = (e: Etape) => e === "portrait";

/**
 * L'étape d'une réponse gardée par l'ancien parcours (sans version : 1 le clone, 1b l'avatar, 2 le travail, 3 les corvées,
 * 4 les outils, 5 l'écriture, 6 les règles, 7 la construction, 8 le clone prêt). Envoyées, elles vont au portrait ; sinon,
 * tout reprend à « Votre métier », les réponses gardées.
 */
function etapeAncienne(etape: unknown, envoye: boolean): Etape {
  if (envoye && (etape === "7" || etape === "8")) return "portrait";
  return "metier";
}

/**
 * Les réponses gardées, relues champ par champ : un stockage abîmé, d'une autre version ou modifié à la main ne donne jamais
 * qu'une valeur permise (le reste repart de zéro). Les champs de l'ancien parcours (corvées, écriture) sont laissés.
 */
export function lireReponses(brut: string | null | undefined): Reponses {
  const r = vides();
  let o: Record<string, unknown>;
  try {
    const v = JSON.parse(brut ?? "null");
    if (!v || typeof v !== "object" || Array.isArray(v)) return r;
    o = v as Record<string, unknown>;
  } catch {
    return r;
  }
  r.envoye = o.envoye === true;
  const k = o.version === VERSION;
  if (k || o.version === 2) {
    // Le clone prêt (`pret`, retiré au lot O7) reprend à la construction, qui mène à la suite.
    if (estEtape(o.etape)) r.etape = o.etape;
    else if (o.etape === "pret") r.etape = "portrait";
  } else r.etape = etapeAncienne(o.etape, r.envoye);
  const c = o.clone && typeof o.clone === "object" ? (o.clone as Record<string, unknown>) : null;
  if (c && estMascotte(c.mascotte)) r.clone = { mascotte: c.mascotte };
  else if (c && c.avatar === true) r.clone = { avatar: true };
  // Le prénom : `nom` depuis la version 3 ; avant, le prénom de l'avatar (dans le clone, ou `nomAvatar`).
  // Avant, `nomAvatar` restait gardé au retour à une mascotte : il ne vaut que pour un avatar.
  r.nom = texte(k ? o.nom : typeof c?.nom === "string" && c.nom.trim() ? c.nom : c?.avatar === true ? o.nomAvatar : "", LIMITES.nom);
  r.travail = texte(o.travail, LIMITES.travail);
  if (Array.isArray(o.outils)) r.outils = [...new Set((o.outils as unknown[]).filter((x): x is string => typeof x === "string" && ID_OUTIL.test(x)))].slice(0, LIMITES.outils);
  if (Array.isArray(o.regles)) r.regles = reglesGardees(REGLES.filter((x) => (o.regles as unknown[]).includes(x)), r.outils);
  else r.regles = reglesGardees([], r.outils);
  r.regleAutre = texte(o.regleAutre, LIMITES.autre);
  if (Array.isArray(o.passees)) {
    const n = (o.passees as unknown[]).filter((x): x is number => Number.isInteger(x)).map((x) => (k ? (PASSABLES.includes(x) ? x : undefined) : ANCIENS[x]));
    r.passees = [...new Set(n.filter((x): x is number => x !== undefined))].sort((a, b) => a - b);
  }
  return r;
}

/** Les réponses à garder dans le navigateur : la version, la date de l'écriture (trente jours au plus), les réponses. */
export function aGarder(r: Reponses, maintenant: number): string {
  return JSON.stringify({ ...r, version: VERSION, le: maintenant });
}

/** L'écran d'après ; null après le portrait (la construction y suit). */
export function suivante(e: Etape): Etape | null {
  if (e === "presentation") return "metier";
  if (e === "metier") return "outils";
  if (e === "outils") return "clone";
  if (e === "clone" || e === "avatar") return "limites";
  if (e === "limites") return "portrait";
  return null;
}

/** Passer « Ses limites » revient aux trois protections ; une autre limite cochée se retire, une règle déjà écrite reste. */
export function passerRegles(r: Reponses): Reponses {
  return { ...noterPassee(r, NUMEROS.limites, true), regles: [...LIMITES_SURES] };
}

/** Un écran passé, ou répondu : il entre dans `passees`, ou en sort. */
export function noterPassee(r: Reponses, n: number, passee: boolean): Reponses {
  const p = r.passees.filter((x) => x !== n);
  return { ...r, passees: passee ? [...p, n].sort((a, b) => a - b) : p };
}

/** Où le navigateur garde les réponses et l'avatar : une clé par compte, jamais lue par un autre compte du même navigateur. */
export const PREFIXE = "megga-premiers-pas";
/**
 * L'en-tête par lequel l'onboarding dit pour quel compte il agit : un onglet resté ouvert pour un compte (déconnecté, puis un
 * autre connecté ailleurs) n'agit jamais sur l'autre.
 */
export const ENTETE_COMPTE = "x-megga-compte";
/**
 * L'en-tête du compte de l'onglet (ENTETE_COMPTE) nomme-t-il un autre compte que celui-ci ? Sans en-tête, non. La règle des
 * routes de l'espace du clone (lib/clone-session.ts, sessionDuCompte) et de celles du compte chez Better Auth (lib/auth.ts).
 */
export function autreCompte(entetes: Headers | null | undefined, utilisateur: string): boolean {
  const compte = entetes?.get(ENTETE_COMPTE) ?? null;
  return compte !== null && compte !== utilisateur;
}
/**
 * L'en-tête que le proxy pose sur l'adresse de la conversation (/clone) : la mise en page du logiciel décide l'onboarding
 * avant la page ; la réponse (en flux) ne porte alors que la redirection, rien du logiciel.
 */
export const ENTETE_CONVERSATION = "x-megga-conversation";
/**
 * L'en-tête où le proxy garde l'adresse demandée d'un écran de l'onboarding, de l'inscription ou de l'étape de sécurité, sa
 * recherche comprise (l'offre venue du site) : les écrans d'un parcours mènent à la même page pour Next (proxy.ts), qui ne
 * connaît plus l'écran que par lui.
 */
export const ENTETE_ECRAN = "x-megga-ecran";
/** Un chemin d'adresse sans ses %xx, comme le lit le tri de Next (/clone/%70remiers-pas) ; mal codé, tel quel. */
export function cheminDecode(chemin: string): string {
  try {
    return decodeURIComponent(chemin);
  } catch {
    return chemin;
  }
}
/** L'adresse gardée dans l'en-tête, en deux : son chemin décodé (null : pas d'en-tête) et sa recherche. */
export function lireAdresse(adresse: string | null): { chemin: string | null; recherche: URLSearchParams } {
  // Coupée au premier « ? » : une recherche peut en porter d'autres.
  const [, chemin, recherche] = /^([^?]*)(.*)$/.exec(adresse ?? "") ?? [];
  return { chemin: chemin ? cheminDecode(chemin) : null, recherche: new URLSearchParams(recherche) };
}
/** L'écran que nomme l'adresse demandée (null : l'adresse seule, ou inconnue), et sa recherche. */
export function ecranDemande(entetes: Headers): { etape: Etape | null; recherche: Record<string, string> } {
  const { chemin, recherche } = lireAdresse(entetes.get(ENTETE_ECRAN));
  return { etape: etapeDeLAdresse(chemin), recherche: Object.fromEntries(recherche) };
}
export const cleReponses = (utilisateur: string) => `${PREFIXE}:${utilisateur}`;
export const cleAvatar = (utilisateur: string) => `${PREFIXE}-avatar:${utilisateur}`;

/**
 * Ce que l'onboarding a gardé dans ce navigateur, effacé : tout, à la déconnexion, à la suppression du compte et à la fin ;
 * tout sauf ce qui est à `garder` (un compte), à l'ouverture de l'onboarding, pour qu'aucun autre compte n'y laisse rien.
 */
export function oublierPremiersPas(s: Pick<Storage, "length" | "key" | "removeItem">, garder?: string): void {
  // Les deux clés exactes du compte à garder, jamais une fin de clé qui ressemblerait à la sienne.
  const siennes = garder === undefined ? [] : [cleReponses(garder), cleAvatar(garder)];
  const cles: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(PREFIXE) && !siennes.includes(k)) cles.push(k);
  }
  for (const k of cles) s.removeItem(k);
}

/** Des réponses gardées ne vivent pas plus de trente jours dans un navigateur. */
export const DUREE_MS = 30 * 24 * 3600_000;
/** Des réponses gardées trop vieilles (le champ `le`, posé à chaque écriture), ou sans date : à oublier. */
export function perimees(brut: string | null, maintenant: number): boolean {
  if (!brut) return false;
  try {
    const le = (JSON.parse(brut) as { le?: unknown }).le;
    return typeof le !== "number" || maintenant - le > DUREE_MS || le > maintenant + 60_000;
  } catch {
    return true;
  }
}

/**
 * Les réponses périmées oubliées, avec leur avatar, et tout avatar resté seul : à l'ouverture de l'onboarding et à la
 * connexion, pour qu'un onboarding abandonné ne reste pas dans un navigateur.
 */
export function purgerPerimees(s: Pick<Storage, "length" | "key" | "getItem" | "removeItem">, maintenant: number): void {
  const cles: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(PREFIXE)) cles.push(k);
  }
  for (const k of cles) {
    const avatar = k.startsWith(`${PREFIXE}-avatar:`);
    const reponses = avatar ? `${PREFIXE}:${k.slice(`${PREFIXE}-avatar:`.length)}` : k;
    if (avatar ? s.getItem(reponses) === null || perimees(s.getItem(reponses), maintenant) : perimees(s.getItem(k), maintenant)) s.removeItem(k);
  }
}

/** Le côté le plus long de l'avatar gardé, et son poids au plus (l'image est réduite dans le navigateur avant d'être gardée). */
export const AVATAR = { cote: 512, poids: 400_000 } as const;

/** Un avatar gardé : une image WebP, PNG ou JPEG encodée en base64, de poids raisonnable ; rien d'autre ne s'affiche. */
export function avatarValide(v: unknown): v is string {
  return typeof v === "string" && v.length <= AVATAR.poids && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v);
}

// La porte du clone (contrat écrit pour Thomas le 30.11.2026 : side-session-notes, lot6-contrat-porte-pour-thomas.md) : ce que
// la console envoie à « Créer mon clone », et ce qu'elle relit de la construction et du clone. Rien de la porte n'arrive au
// navigateur sans être relu champ par champ ; une forme inconnue ne s'affiche pas (Q10 : seulement ce que le clone fait).

/**
 * Les réponses telles que la porte les reçoit (POST /accueil/reponses, forme K du contrat O3) : un écran passé n'envoie rien
 * de lui ; les limites partent toujours (les protections, et celles que les outils envoyés rendent possibles). Null sans
 * clone prêt : rien ne part.
 */
/** Les outils qui partent au clone : aucun si l'écran « Vos outils » a été passé. Les limites proposées en suivent. */
export const outilsEnvoyes = (r: Reponses): string[] => (r.passees.includes(NUMEROS.outils) ? [] : r.outils);

export function pourLaPorte(r: Reponses) {
  if (!r.clone || !clonePret(r)) return null;
  const p = new Set(r.passees);
  const nom = prenomDuClone(r.nom) || undefined;
  const outils = outilsEnvoyes(r);
  return {
    parcours: "k" as const,
    clone: "mascotte" in r.clone ? { mascotte: r.clone.mascotte, ...(nom ? { nom } : {}) } : { avatar: true as const, nom: nom! },
    travail: p.has(NUMEROS.metier) ? undefined : r.travail.trim() || undefined,
    outils,
    regles: reglesGardees(r.regles, outils),
    regleAutre: r.regleAutre.trim() || undefined,
    passees: r.passees.filter((n) => PASSABLES.includes(n)),
  };
}

/** Les étapes de la construction que l'écran 7 sait dire, dans l'ordre où la porte les donne (`agents` : lot O5b, les spécialistes
 * choisis au Portrait). */
export const CLES_CONSTRUCTION = ["reponses", "competences", "outils", "agents", "missions"] as const;
export type CleConstruction = (typeof CLES_CONSTRUCTION)[number];
export const ETATS_CONSTRUCTION = ["attente", "en_cours", "fait", "echec"] as const;
export type EtapeConstruction = { cle: CleConstruction; etat: (typeof ETATS_CONSTRUCTION)[number]; nombre?: number; sur?: number };
/** `echec` : une étape a échoué, même une que l'écran ne sait pas dire (« Réessayer » s'affiche toujours alors). */
export type Construction = { etapes: EtapeConstruction[]; finie: boolean; echec: boolean };
export type MissionPrete = { id: number; description: string; avecAccord: boolean };

const entier = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10_000 ? (v as number) : undefined);

/** La construction lue à la porte (GET /accueil) ; null s'il n'y en a pas, ou si elle est illisible. */
export function lireConstruction(v: unknown): Construction | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if (!Array.isArray(c.etapes)) return null;
  const etapes: EtapeConstruction[] = [];
  const echec = (c.etapes as unknown[]).some((e) => !!e && typeof e === "object" && (e as Record<string, unknown>).etat === "echec");
  for (const e of c.etapes.slice(0, 10) as unknown[]) {
    if (!e || typeof e !== "object") continue;
    const x = e as Record<string, unknown>;
    if (!(CLES_CONSTRUCTION as readonly unknown[]).includes(x.cle) || !(ETATS_CONSTRUCTION as readonly unknown[]).includes(x.etat)) continue;
    if (etapes.some((y) => y.cle === x.cle)) continue;
    let nombre = entier(x.nombre);
    let sur = entier(x.sur);
    // L'ancienne forme compte six questions, les deux plus posées passées d'office : « Vos réponses » ne compte que les
    // questions posées (sur 6 − 2). La forme K compte les siennes (sur 3) telles quelles.
    if (x.cle === "reponses" && sur !== undefined && sur > 3) {
      sur = Math.max(0, sur - 2);
      if (nombre !== undefined) nombre = Math.min(nombre, sur);
    }
    etapes.push({ cle: x.cle as CleConstruction, etat: x.etat as EtapeConstruction["etat"], ...(nombre === undefined ? {} : { nombre }), ...(sur === undefined ? {} : { sur }) });
  }
  return { etapes, finie: c.finie === true && !echec && etapes.every((e) => e.etat === "fait"), echec };
}

/** Les missions prêtes (GET /accueil, champ missions), écrites par le clone ; trente au plus. */
export function lireMissions(v: unknown): MissionPrete[] {
  if (!Array.isArray(v)) return [];
  return v
    .flatMap((m: unknown) => {
      if (!m || typeof m !== "object") return [];
      const x = m as Record<string, unknown>;
      const id = Number(x.id);
      const description = typeof x.description === "string" ? x.description.trim().slice(0, LIMITES.autre) : "";
      return Number.isInteger(id) && id > 0 && description ? [{ id, description, avecAccord: x.avecAccord === true }] : [];
    })
    .slice(0, 30);
}

/** L'identité du clone (GET /profil) : une mascotte, ou un avatar avec son prénom. Zephi à défaut (toile, lot 5). */
export type Profil = { nom: string; mascotte: Mascotte | null; avatar: boolean };
export const PROFIL_DEFAUT: Profil = { nom: "Zephi", mascotte: "Zephi", avatar: false };
/** Le profil que la porte renvoie, relu ; null s'il n'a pas la forme attendue. */
export function lireProfilOuNull(v: unknown): Profil | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  if (estMascotte(p.mascotte)) {
    // Le nom donné à la mascotte (forme K), s'il est de ceux que la porte accepte ; sinon celui de la mascotte.
    const donne = typeof p.nom === "string" ? prenomDuClone(p.nom.slice(0, LIMITES.nom)) : null;
    return { nom: donne || p.mascotte, mascotte: p.mascotte, avatar: false };
  }
  const nom = texte(p.nom, LIMITES.nom).trim();
  return p.avatar === true && nom ? { nom, mascotte: null, avatar: true } : null;
}

/** L'écran d'un champ que la porte refuse (un secret dans un texte, une valeur hors de la liste) ; la dernière à défaut. */
export function etapeDuChamp(champ: string | undefined): Etape {
  return (champ && ETAPES_DES_CHAMPS.get(champ)) || "limites";
}
// Les champs de la forme K (contrat O3) ; un champ d'une forme passée (corvées, écriture) revient aux limites.
const ETAPES_DES_CHAMPS = new Map<string, Etape>([
  ["clone", "clone"],
  ["nom", "clone"],
  ["avatar", "avatar"],
  ["travail", "metier"],
  ["outils", "outils"],
  ["regles", "limites"],
  ["regleAutre", "limites"],
  ["passees", "limites"],
  ["parcours", "limites"],
]);

// Le Portrait (écran 7 de l'onboarding K, lot O5b ; contrat de la porte « B2 → D ») : l'équipe proposée, les tâches repérées
// et le livrable, calculés par la porte (POST et GET /accueil/portrait), relus ici champ par champ avant d'aller au navigateur ;
// puis les choix du client, qui partent avec les réponses. Les textes des tâches ne repartent jamais : seulement leurs rangs.

export const CLES_PORTRAIT = ["analyse", "equipe", "livrable"] as const;
export type ClePortrait = (typeof CLES_PORTRAIT)[number];
export type EtatPortrait = (typeof ETATS_CONSTRUCTION)[number];
export const ETATS_LIVRABLE = ["attente", "en_cours", "fait", "echec", "plafond", "absent"] as const;
export type EtatLivrable = (typeof ETATS_LIVRABLE)[number];
/** La clé d'un Portrait gardé par la porte : « p2_ » et 64 signes hexadécimaux (clone, portrait/calcul.ts, cleDe). */
export const CLE_PORTRAIT = /^p2_[0-9a-f]{64}$/;
/** Un identifiant du catalogue des spécialistes (clone/commun/specialistes.json). */
export const ID_SPECIALISTE = /^[a-z0-9][a-z0-9-]{0,79}$/;
/** Les bornes de la relecture : celles de la porte (80 et 60 caractères), avec de la marge ; le livrable, 250 mots au plus. */
export const BORNES_PORTRAIT = { equipe: 3, taches: 3, tache: 120, livrable: 4000, specialistes: 20, correction: 500 } as const;

export type Portrait = {
  vide: false;
  cle: string;
  etapes: { cle: ClePortrait; etat: EtatPortrait }[];
  equipe: { specialiste: string; tache: string }[];
  taches: { rang: number; texte: string }[];
  livrable: { etat: EtatLivrable; texte: string; specialistes: string[] };
  /** Les livrables qu'il reste à ce compte (une correction en coûte un). */
  restantes: number;
};
/** Écrans 3 et 4 passés, ou rien à lire : rien n'est calculé. */
export type PortraitVide = { vide: true };

/** Un texte court de la porte, sur une ligne, sans signes de contrôle ; vide s'il n'en est pas un. */
function ligne(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Le Portrait rendu par la porte, relu champ par champ ; null s'il n'a pas la forme du contrat. */
export function lirePortrait(v: unknown): Portrait | PortraitVide | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const p = v as Record<string, unknown>;
  if (p.vide === true) return { vide: true };
  if (typeof p.cle !== "string" || !CLE_PORTRAIT.test(p.cle)) return null;
  const etapes: Portrait["etapes"] = [];
  for (const e of (Array.isArray(p.etapes) ? p.etapes : []).slice(0, 10) as unknown[]) {
    const x = e && typeof e === "object" ? (e as Record<string, unknown>) : {};
    if (!(CLES_PORTRAIT as readonly unknown[]).includes(x.cle) || !(ETATS_CONSTRUCTION as readonly unknown[]).includes(x.etat)) continue;
    if (!etapes.some((y) => y.cle === x.cle)) etapes.push({ cle: x.cle as ClePortrait, etat: x.etat as EtatPortrait });
  }
  const equipe: Portrait["equipe"] = [];
  for (const e of (Array.isArray(p.equipe) ? p.equipe : []).slice(0, 10) as unknown[]) {
    const x = e && typeof e === "object" ? (e as Record<string, unknown>) : {};
    if (typeof x.specialiste !== "string" || !ID_SPECIALISTE.test(x.specialiste) || equipe.some((y) => y.specialiste === x.specialiste)) continue;
    if (equipe.length < BORNES_PORTRAIT.equipe) equipe.push({ specialiste: x.specialiste, tache: ligne(x.tache, BORNES_PORTRAIT.tache) });
  }
  const taches: Portrait["taches"] = [];
  for (const e of (Array.isArray(p.taches) ? p.taches : []).slice(0, 10) as unknown[]) {
    const x = e && typeof e === "object" ? (e as Record<string, unknown>) : {};
    const texte = ligne(x.texte, BORNES_PORTRAIT.tache);
    if (!Number.isInteger(x.rang) || (x.rang as number) < 0 || (x.rang as number) > 9 || !texte || taches.some((y) => y.rang === x.rang)) continue;
    if (taches.length < BORNES_PORTRAIT.taches) taches.push({ rang: x.rang as number, texte });
  }
  const l = p.livrable && typeof p.livrable === "object" ? (p.livrable as Record<string, unknown>) : {};
  const etatL: EtatLivrable = (ETATS_LIVRABLE as readonly unknown[]).includes(l.etat) ? (l.etat as EtatLivrable) : "absent";
  // Le livrable garde ses retours à la ligne ; les autres signes de contrôle partent.
  const texte =
    typeof l.texte === "string"
      ? l.texte.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, BORNES_PORTRAIT.livrable)
      : "";
  const specialistes = [...new Set((Array.isArray(l.specialistes) ? l.specialistes : []).filter((s): s is string => typeof s === "string" && ID_SPECIALISTE.test(s)))].slice(0, BORNES_PORTRAIT.equipe);
  // Un livrable « fait » sans texte ne se montre pas comme fait.
  const livrable = { etat: etatL === "fait" && !texte ? ("echec" as const) : etatL, texte, specialistes };
  const restantes = Number.isInteger(p.restantes) && (p.restantes as number) >= 0 ? Math.min(p.restantes as number, 10) : 0;
  return { vide: false, cle: p.cle, etapes, equipe, taches, livrable, restantes };
}

/** Ce que le client a choisi au Portrait : les spécialistes cochés (proposés ou ajoutés), les rangs des tâches, « Autre chose ». */
export type ChoixPortrait = { cle: string; specialistes: string[]; taches: number[]; autre: string; livrable: boolean };

/**
 * Les choix du Portrait relus (le navigateur, puis la route) ; null s'ils n'ont pas la forme attendue. `catalogue` : les
 * identifiants permis (le catalogue des spécialistes) ; un spécialiste hors de lui est retiré.
 */
export function lireChoixPortrait(v: unknown, catalogue: (id: string) => boolean): ChoixPortrait | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  if (typeof c.cle !== "string" || !CLE_PORTRAIT.test(c.cle)) return null;
  const specialistes = [...new Set((Array.isArray(c.specialistes) ? c.specialistes : []).filter((s): s is string => typeof s === "string" && ID_SPECIALISTE.test(s) && catalogue(s)))].slice(0, BORNES_PORTRAIT.specialistes);
  const taches = [...new Set((Array.isArray(c.taches) ? c.taches : []).filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 10))].sort((a, b) => a - b).slice(0, 10);
  return { cle: c.cle, specialistes, taches, autre: texte(c.autre, LIMITES.autre).trim(), livrable: c.livrable === true };
}

/** Les choix tels que la porte les reçoit (champ `portrait` de POST /accueil/reponses) : « Autre chose » vide ne part pas. */
export function choixPourLaPorte(c: ChoixPortrait) {
  return { cle: c.cle, specialistes: c.specialistes, taches: c.taches, ...(c.autre ? { autre: c.autre } : {}), livrable: c.livrable };
}

/** Le métier et les outils que le Portrait lit (POST /accueil/portrait) : rien d'un écran passé. */
export function entreesPortrait(r: Reponses): { travail: string; outils: string[] } {
  return { travail: r.passees.includes(NUMEROS.metier) ? "" : r.travail.trim(), outils: outilsEnvoyes(r) };
}
/** Écrans 3 et 4 passés (ou rien à lire) : le Portrait n'appelle pas la porte. */
export const portraitVide = (r: Reponses) => {
  const e = entreesPortrait(r);
  return !e.travail && !e.outils.length;
};
