// L'onboarding du clone (lot 6 de l'audit ; toile « Logiciel du clone », page Onboarding, v270) : les questions posées une par
// écran avant le logiciel, et les réponses gardées dans le navigateur jusqu'à « Créer mon clone » (décision C de Julien du
// 30.11.2026), puis envoyées au clone en une fois. Des fonctions pures, sans React : l'écran les suit, les essais les vérifient.

/** Les huit mascottes de la toile, dans l'ordre de l'écran 1 ; le nom du clone est celui de sa mascotte. */
export const MASCOTTES = ["Nilo", "Mimo", "Lumo", "Brio", "Kumo", "Tilo", "Ouma", "Zephi"] as const;
export type Mascotte = (typeof MASCOTTES)[number];
/** La mascotte cochée d'avance à l'écran 1 (toile). */
export const MASCOTTE_DEFAUT: Mascotte = "Nilo";

/** Les écrans des questions, dans l'ordre : 1 (choisir son clone), 1 bis (son avatar), puis une question par écran. */
export const ETAPES = ["1", "1b", "2", "3"] as const;
export type Etape = (typeof ETAPES)[number];
/** Le nombre de questions que la barre de progression compte (1 bis est la question 1). */
export const QUESTIONS = 6;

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
  /** Les questions passées (2 à 6) : l'écran 7 compte les réponses données. */
  passees: number[];
};

/** Les longueurs gardées au plus : les mêmes que celles que le clone accepte. */
export const LIMITES = { nom: 40, travail: 2000, autre: 500 } as const;

/** Les réponses de départ : rien de prérempli, chaque client est unique (Julien, 30.11.2026). */
export function vides(): Reponses {
  return { etape: "1", clone: { mascotte: MASCOTTE_DEFAUT }, nomAvatar: "", travail: "", corvees: [], corveeAutre: "", passees: [] };
}

const estEtape = (v: unknown): v is Etape => typeof v === "string" && (ETAPES as readonly string[]).includes(v);
const estMascotte = (v: unknown): v is Mascotte => typeof v === "string" && (MASCOTTES as readonly string[]).includes(v);
const texte = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** L'étape lue dans l'adresse (?etape=2), si c'en est une. */
export function etapeDe(v: string | null | undefined): Etape | null {
  return estEtape(v) ? v : null;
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
  if (estEtape(o.etape)) r.etape = o.etape;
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
  if (Array.isArray(o.passees)) r.passees = [...new Set((o.passees as unknown[]).filter((n): n is number => Number.isInteger(n) && (n as number) >= 2 && (n as number) <= QUESTIONS))].sort((a, b) => a - b);
  return r;
}

/** Le numéro de la question d'un écran, pour la barre de progression (1 bis compte pour 1). */
export function question(e: Etape): number {
  return e === "1b" ? 1 : Number(e);
}

/** L'écran d'avant (la flèche de retour de la carte) ; aucun avant la question 1. Après l'avatar, on revient au choix. */
export function precedente(e: Etape): Etape | null {
  if (e === "1") return null;
  if (e === "1b" || e === "2") return "1";
  return ETAPES[ETAPES.indexOf(e) - 1];
}

/** L'écran d'après ; null après la dernière question codée. */
export function suivante(e: Etape): Etape | null {
  if (e === "1" || e === "1b") return "2";
  return ETAPES[ETAPES.indexOf(e) + 1] ?? null;
}

/** Une question passée, ou répondue : elle entre dans `passees`, ou en sort. */
export function noterPassee(r: Reponses, n: number, passee: boolean): Reponses {
  const p = r.passees.filter((x) => x !== n);
  return { ...r, passees: passee ? [...p, n].sort((a, b) => a - b) : p };
}

/** Où le navigateur garde les réponses et l'avatar : une clé par compte, jamais lue par un autre compte du même navigateur. */
export const PREFIXE = "megga-premiers-pas";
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
