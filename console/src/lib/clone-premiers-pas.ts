// L'onboarding du clone (lot 6 de l'audit ; toile « Logiciel du clone », page Onboarding, v270) : les questions posées une par
// écran avant le logiciel, et les réponses gardées dans le navigateur jusqu'à « Créer mon clone » (décision C de Julien du
// 30.11.2026), puis envoyées au clone en une fois. Des fonctions pures, sans React : l'écran les suit, les essais les vérifient.

/** Les huit mascottes de la toile, dans l'ordre de l'écran 1 ; le nom du clone est celui de sa mascotte. */
export const MASCOTTES = ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"] as const;
export type Mascotte = (typeof MASCOTTES)[number];
/** La mascotte cochée d'avance à l'écran 1 (toile). */
export const MASCOTTE_DEFAUT: Mascotte = "Nilo";

/**
 * Les écrans de l'onboarding K (Julien, 19-20.12.2026 ; pré-production) après l'inscription, dans l'ordre : votre métier, vos
 * outils, votre clone (et son avatar, une sous-adresse de « Votre clone »), ses limites, puis le portrait : la construction
 * (`portrait`), puis le clone prêt (`pret`), à la même adresse. Chaque écran a son nom, et son adresse
 * (/clone/premiers-pas/metier…). Les corvées et l'écriture (les anciens écrans 3 et 5) ne sont plus posées.
 */
export const ETAPES = ["metier", "outils", "clone", "avatar", "limites", "portrait", "pret"] as const;
export type Etape = (typeof ETAPES)[number];
/** Les questions de l'ancien parcours, de 2 à 6 : leurs numéros restent ceux que `passees` et la porte connaissent. */
export const QUESTIONS = 6;
/** La version des réponses gardées : sans elle, elles viennent de l'ancien parcours (écrans 1 à 8). */
export const VERSION = 2;

/** Les numéros de l'ancien parcours que chaque question garde dans `passees`, pour la porte (pourLaPorte). */
export const NUMEROS = { metier: 2, outils: 4, limites: 6 } as const;
/** Les questions qui ne sont plus posées (les corvées, l'écriture) : comptées passées à l'envoi, rien n'en part. */
export const NON_POSEES: readonly number[] = [3, 5];

/** Les corvées proposées à la question 3 : leurs codes, que le clone reçoit tels quels (les mots sont dans textes-clone). */
export const CORVEES = [
  "repondre_mails",
  "caler_rdv",
  "envoyer_devis",
  "relancer_factures",
  "ranger_factures",
  "formulaires",
  "suivre_commande",
  "resilier_abonnement",
  "publier_reseaux",
  "comptes_rendus",
  "preparer_reunions",
  "chercher_info",
] as const;
export type Corvee = (typeof CORVEES)[number];

/** Les limites proposées à la question 6, par leurs codes ; les trois premières sont les limites sûres, cochées d'avance. */
export const REGLES = ["envoyer_message", "payer", "supprimer", "accepter_rdv", "parler_tarifs", "repondre_week_end"] as const;
export type Regle = (typeof REGLES)[number];
/** Envoyer, payer, supprimer attendent votre accord : cochées d'avance, et gardées quand on passe la question 6 (toile v270). */
export const LIMITES_SURES: readonly Regle[] = ["envoyer_message", "payer", "supprimer"];

/** La question 5 : la longueur des messages, et comment on s'adresse aux clients (cochées d'avance comme dans la toile). */
export const LONGUEURS = ["courts", "detailles"] as const;
export type Longueur = (typeof LONGUEURS)[number];
export const ADRESSES = ["tu", "vous", "selon"] as const;
export type Adresse = (typeof ADRESSES)[number];

/**
 * Les familles de la question 4 (toile O4-Outils), par les identifiants du catalogue des intégrations ; « Toutes » montre tout
 * le catalogue. « Pour vous » part des corvées choisies à la question 3, puis reprend la liste de la toile.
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
/**
 * Les outils cochés d'avance à la question 4, ceux de la toile (O4-Outils, T4-Outils) : Julien a fait passer la toile avant
 * sa décision du 30.11.2026 (« rien de prérempli »), issue #457 du 13.12.2026. Un choix gardé, même vide, n'est jamais rempli
 * de nouveau.
 */
export const OUTILS_DEFAUT: readonly string[] = Object.freeze(["gmail", "googlecalendar", "notion", "stripe"]);

/**
 * Le message écrit d'avance à la question 5 est celui de la toile (O5-Ecriture, T5-Ecriture ; Julien, issue #457), affiché
 * par l'écran (`TC.premiersPas.exempleEcriture`) tant que le champ n'a pas été touché (`exemple: null`) : il n'est jamais
 * gardé tel quel, et ne part jamais au clone, qui apprendrait sinon la façon d'écrire de quelqu'un d'autre. Un texte qui le
 * garde en bonne partie (prénoms ou dates changés, une faute corrigée, un message ajouté dessous) ne part pas non plus :
 * plutôt aucun message qu'un message mêlé à celui de la toile. La mesure : la moitié au moins des paires de mots qui se
 * suivent dans l'exemple se retrouvent dans le texte. Les mots isolés ne suffisent pas (une formule polie en partage
 * beaucoup), les paires restent propres à l'exemple. Les exemples sont décrits ici par leurs mots, sans les textes de
 * l'écran, que le proxy n'a pas à charger ; un essai vérifie que le dernier est bien celui qui s'affiche.
 *
 * La liste ne fait que grandir : un exemple remplacé reste, car un navigateur peut encore le garder (champ touché puis
 * remis tel quel) et l'envoyer après la mise en ligne du suivant.
 */
export const EXEMPLES_TOILE: readonly (readonly string[])[] = Object.freeze([
  ["bonjour", "julie", "avec", "plaisir", "je", "vous", "envoie", "le", "devis", "d", "ici", "demain", "fin", "juin", "c", "est", "jouable", "belle", "journee", "camille"],
]);
/** Les mots d'un texte, dans l'ordre : minuscules, sans accents, coupés à tout ce qui n'est ni lettre ni chiffre. */
export const motsDe = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    // L'apostrophe lettre (U+02BC) compte pour une lettre : coupée à la main, comme les autres apostrophes.
    .replace(/ʼ/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const paires = (mots: readonly string[]) => new Set(mots.slice(1).map((m, i) => `${mots[i]} ${m}`));
/** Un texte qui porte encore, pour moitié au moins, un exemple de la toile. */
export const estExempleDefaut = (t: string) => {
  const dans = paires(motsDe(t));
  return EXEMPLES_TOILE.some((e) => {
    const p = [...paires(e)];
    return p.length > 0 && p.filter((x) => dans.has(x)).length * 2 >= p.length;
  });
};

const POUR_VOUS_TOILE = ["gmail", "googlecalendar", "notion", "stripe", "figma", "googledrive", "whatsapp", "instagram", "linkedin", "canva", "dropbox", "trello", "calendly", "zoom", "quickbooks", "docusign"];
const OUTILS_DES_CORVEES: Record<Corvee, string[]> = {
  repondre_mails: ["gmail", "outlook"],
  caler_rdv: ["googlecalendar", "calendly", "zoom"],
  envoyer_devis: ["quickbooks", "docusign", "stripe"],
  relancer_factures: ["stripe", "quickbooks", "xero"],
  ranger_factures: ["googledrive", "dropbox", "quickbooks"],
  formulaires: ["typeform", "docusign", "googledocs"],
  suivre_commande: ["shopify", "gmail"],
  resilier_abonnement: ["gmail", "paypal"],
  publier_reseaux: ["linkedin", "instagram", "facebook", "canva"],
  comptes_rendus: ["notion", "googledocs"],
  preparer_reunions: ["googlecalendar", "zoom", "notion"],
  chercher_info: ["notion", "googledrive"],
};
/**
 * « Pour vous » : les outils des corvées choisies d'abord, un par corvée à tour de rôle (aucune corvée ne perd son premier
 * outil), puis ceux de la toile ; seize au plus, et toujours les outils cochés d'avance : la première vue montre ce qui
 * partira.
 */
export function pourVous(corvees: readonly Corvee[]): string[] {
  const tours = Math.max(0, ...corvees.map((c) => OUTILS_DES_CORVEES[c].length));
  const tires: string[] = [];
  for (let i = 0; i < tours; i++) for (const c of corvees) if (OUTILS_DES_CORVEES[c][i]) tires.push(OUTILS_DES_CORVEES[c][i]);
  let places = 16 - OUTILS_DEFAUT.length;
  return [...new Set([...tires, ...POUR_VOUS_TOILE])].filter((s) => OUTILS_DEFAUT.includes(s) || places-- > 0);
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
  return cherche ? liste.filter((e) => compacte(e.n).includes(cherche) || compacte(e.s).includes(cherche)) : [];
}

/** Le clone choisi : une mascotte, ou un avatar importé avec son prénom. */
export type CloneChoisi = { mascotte: Mascotte } | { avatar: true; nom: string };

export type Reponses = {
  /** L'écran où reprendre (la dernière question ouverte). */
  etape: Etape;
  clone: CloneChoisi;
  /** Le prénom donné à l'avatar, gardé même quand on revient à une mascotte (toile : il revient dans le champ). */
  nomAvatar: string;
  travail: string;
  corvees: Corvee[];
  corveeAutre: string;
  /** Les intégrations choisies à la question 4 : leurs identifiants dans le catalogue (gmail, notion…). */
  outils: string[];
  longueur: Longueur;
  adresse: Adresse;
  /** Un message envoyé par le titulaire, pour sa façon d'écrire ; null tant que le champ n'est pas touché (l'exemple de la toile s'affiche). */
  exemple: string | null;
  regles: Regle[];
  regleAutre: string;
  /** Les questions passées (2 à 6) : l'écran 7 compte les réponses données. */
  passees: number[];
  /** Les réponses parties au clone (« Créer mon clone ») : plus de retour aux questions. */
  envoye: boolean;
};

/** Les longueurs gardées au plus : les mêmes que celles que le clone accepte. */
export const LIMITES = { nom: 40, travail: 2000, autre: 500, exemple: 4000, outils: 100 } as const;

/**
 * Le prénom d'un avatar, que la porte garde comme le nom sous lequel le clone se présente : des lettres (et leurs signes),
 * l'espace, l'apostrophe et le trait d'union, 40 au plus (la règle de la porte). Tapé sur un téléphone, l'apostrophe
 * typographique devient la droite.
 */
export const PRENOM_CLONE = /^[\p{L}][\p{L}\p{M}' -]{0,39}$/u;
export const prenomNormal = (t: string) => t.normalize("NFC").replace(/[’‘ʼ]/g, "'").trim();

/**
 * Les réponses de départ : Nilo à l'écran 1, les outils de la toile à l'écran 4, Courts, Selon la personne et l'exemple de la
 * toile à l'écran 5, les limites sûres à l'écran 6.
 */
export function vides(): Reponses {
  return {
    etape: "metier",
    clone: { mascotte: MASCOTTE_DEFAUT },
    nomAvatar: "",
    travail: "",
    corvees: [],
    corveeAutre: "",
    outils: [...OUTILS_DEFAUT],
    longueur: "courts",
    adresse: "selon",
    exemple: null,
    regles: [...LIMITES_SURES],
    regleAutre: "",
    passees: [],
    envoye: false,
  };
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

/** L'adresse d'un écran : le portrait garde la sienne de la construction au clone prêt ; l'avatar est sous « Votre clone ». */
export const BASE_PREMIERS_PAS = "/clone/premiers-pas";
export function adresseDe(e: Etape): string {
  const bout = e === "avatar" ? "clone/avatar" : e === "pret" ? "portrait" : e;
  return `${BASE_PREMIERS_PAS}/${bout}`;
}

/**
 * L'écran que nomme une adresse (/clone/premiers-pas/outils) ; null pour l'adresse seule (on reprend là où l'on s'était
 * arrêté) ou une adresse inconnue. Le portrait s'y lit `portrait` : l'écran du clone prêt se décide avec la construction.
 */
export function etapeDeLAdresse(chemin: string | null | undefined): Etape | null {
  if (!chemin?.startsWith(BASE_PREMIERS_PAS)) return null;
  const bouts = chemin.slice(BASE_PREMIERS_PAS.length).split("/").filter(Boolean);
  if (bouts.length === 2 && bouts[0] === "clone" && bouts[1] === "avatar") return "avatar";
  if (bouts.length !== 1) return null;
  const e = bouts[0];
  return e === "metier" || e === "outils" || e === "clone" || e === "limites" || e === "portrait" ? e : null;
}

/** Les écrans d'après l'envoi : la construction, puis le clone prêt. */
export const apresEnvoi = (e: Etape) => e === "portrait" || e === "pret";

/**
 * L'étape d'une réponse gardée par l'ancien parcours (sans version : 1 le clone, 1b l'avatar, 2 le travail, 3 les corvées,
 * 4 les outils, 5 l'écriture, 6 les règles, 7 la construction, 8 le clone prêt). Envoyées, elles vont au portrait ; sinon,
 * tout reprend à « Votre métier », les réponses gardées.
 */
function etapeAncienne(etape: unknown, envoye: boolean): Etape {
  if (envoye && etape === "8") return "pret";
  if (envoye && etape === "7") return "portrait";
  return "metier";
}

/**
 * Les réponses gardées, relues champ par champ : un stockage abîmé, d'une autre version ou modifié à la main ne donne jamais
 * qu'une valeur permise (le reste repart de zéro).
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
  if (o.version === VERSION) {
    if (estEtape(o.etape)) r.etape = o.etape;
  } else r.etape = etapeAncienne(o.etape, r.envoye);
  const c = o.clone && typeof o.clone === "object" ? (o.clone as Record<string, unknown>) : null;
  if (c && estMascotte(c.mascotte)) r.clone = { mascotte: c.mascotte };
  else if (c && c.avatar === true) {
    const nom = texte(c.nom, LIMITES.nom).trim();
    if (nom) r.clone = { avatar: true, nom };
  }
  r.nomAvatar = texte(o.nomAvatar, LIMITES.nom);
  r.travail = texte(o.travail, LIMITES.travail);
  if (Array.isArray(o.corvees)) r.corvees = CORVEES.filter((x) => (o.corvees as unknown[]).includes(x));
  r.corveeAutre = texte(o.corveeAutre, LIMITES.autre);
  if (Array.isArray(o.outils)) r.outils = [...new Set((o.outils as unknown[]).filter((x): x is string => typeof x === "string" && ID_OUTIL.test(x)))].slice(0, LIMITES.outils);
  if ((LONGUEURS as readonly unknown[]).includes(o.longueur)) r.longueur = o.longueur as Longueur;
  if ((ADRESSES as readonly unknown[]).includes(o.adresse)) r.adresse = o.adresse as Adresse;
  // Un message gardé, même vide, reste tel quel ; sans texte, le champ n'a pas été touché et l'exemple de la toile s'affiche.
  if (typeof o.exemple === "string") r.exemple = texte(o.exemple, LIMITES.exemple);
  if (Array.isArray(o.regles)) r.regles = REGLES.filter((x) => (o.regles as unknown[]).includes(x));
  r.regleAutre = texte(o.regleAutre, LIMITES.autre);
  if (Array.isArray(o.passees)) r.passees = [...new Set((o.passees as unknown[]).filter((n): n is number => Number.isInteger(n) && (n as number) >= 2 && (n as number) <= QUESTIONS))].sort((a, b) => a - b);
  return r;
}

/** Les réponses à garder dans le navigateur : la version, la date de l'écriture (trente jours au plus), les réponses. */
export function aGarder(r: Reponses, maintenant: number): string {
  return JSON.stringify({ ...r, version: VERSION, le: maintenant });
}

/** L'écran d'après ; null après la construction (le clone prêt vient d'elle). */
export function suivante(e: Etape): Etape | null {
  if (e === "metier") return "outils";
  if (e === "outils") return "clone";
  if (e === "clone" || e === "avatar") return "limites";
  if (e === "limites") return "portrait";
  return null;
}

/** Les réponses telles qu'elles partent : les questions qui ne sont plus posées comptent pour passées. */
export function pourLEnvoi(r: Reponses): Reponses {
  return NON_POSEES.reduce((x, n) => noterPassee(x, n, true), r);
}

/**
 * Passer la question 6 revient aux limites sûres, comme la toile (O6-Regles, v270) : envoyer, payer, supprimer attendent
 * votre accord ; une autre limite cochée se retire, une règle déjà écrite reste.
 */
export function passerRegles(r: Reponses): Reponses {
  return { ...noterPassee(r, 6, true), regles: [...LIMITES_SURES] };
}

/** Une question passée, ou répondue : elle entre dans `passees`, ou en sort. */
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

/** Les réponses telles que la porte les reçoit (POST /accueil/reponses) : une question passée n'envoie rien d'elle. */
export function pourLaPorte(r: Reponses) {
  const p = new Set(r.passees);
  const si = <T>(n: number, v: T) => (p.has(n) ? undefined : v);
  const sansVide = (v: string) => v.trim() || undefined;
  return {
    clone: "mascotte" in r.clone ? { mascotte: r.clone.mascotte } : { avatar: true, nom: r.clone.nom },
    travail: si(2, sansVide(r.travail)),
    corvees: si(3, r.corvees),
    corveeAutre: si(3, sansVide(r.corveeAutre)),
    outils: si(4, r.outils),
    // L'exemple de la toile, même retouché, n'est pas un message du titulaire : il ne part pas.
    ecriture: si(5, { longueur: r.longueur, adresse: r.adresse, exemple: r.exemple === null || estExempleDefaut(r.exemple) ? undefined : sansVide(r.exemple) }),
    // Les limites partent toujours : passer la question 6 garde les trois limites sûres (passerRegles) et la règle écrite.
    regles: r.regles,
    regleAutre: sansVide(r.regleAutre),
    passees: r.passees,
  };
}

/** Les étapes de la construction que l'écran 7 sait dire, dans l'ordre où la porte les donne. */
export const CLES_CONSTRUCTION = ["reponses", "competences", "outils", "missions"] as const;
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
    // La porte compte six questions, les deux plus posées (NON_POSEES) passées d'office : « Vos réponses » ne compte que les
    // questions posées. nombre = 6 − passées ne les compte déjà pas ; sur les retire.
    if (x.cle === "reponses" && sur !== undefined) {
      sur = Math.max(0, sur - NON_POSEES.length);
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
  if (estMascotte(p.mascotte)) return { nom: p.mascotte, mascotte: p.mascotte, avatar: false };
  const nom = texte(p.nom, LIMITES.nom).trim();
  return p.avatar === true && nom ? { nom, mascotte: null, avatar: true } : null;
}

/** L'écran d'un champ que la porte refuse (un secret dans un texte, une valeur hors de la liste) ; la dernière à défaut. */
export function etapeDuChamp(champ: string | undefined): Etape {
  return (champ && ETAPES_DES_CHAMPS.get(champ)) || "limites";
}
// Les corvées et l'écriture ne sont plus posées (rien n'en part) : un refus qui les nommerait revient à la dernière question.
const ETAPES_DES_CHAMPS = new Map<string, Etape>([
  ["clone", "clone"],
  ["avatar", "avatar"],
  ["travail", "metier"],
  ["outils", "outils"],
  ["regles", "limites"],
  ["regleAutre", "limites"],
]);
