// Le parrainage des clients (docs/parrainage.md), tel que la console le lit et le montre. Pur, sans serveur : les pages, les
// routes, les écrans du navigateur et les essais s'en servent. La porte du clone et l'atelier rendent leurs vues ; une vue
// d'une autre forme ne casse rien : un nombre absent reste inconnu (null), jamais 0.

/** L'alphabet des codes, sans les caractères qui se confondent (I, L, O, 0, 1). */
export const ALPHABET_CODE = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LONGUEUR_CODE = 8;
const HORS_ALPHABET = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;
const CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

/** Un code tel qu'on le tape ou qu'il arrive d'un lien : en majuscules, sans rien hors de l'alphabet, 8 caractères au plus. */
export function normaliserCode(v: unknown): string {
  return typeof v === "string" ? v.toUpperCase().replace(HORS_ALPHABET, "").slice(0, LONGUEUR_CODE) : "";
}

/** Un code complet : 8 caractères de l'alphabet. */
export function codeValable(v: unknown): v is string {
  return typeof v === "string" && CODE.test(v);
}

/** Le chemin du lien d'inscription d'un clone, quand la porte ne le donne pas. */
export const cheminInscription = (code: string) => `/clone/inscription?parrain=${encodeURIComponent(code)}`;

/**
 * Le lien complet à partager : l'origine de l'espace client et le chemin rendu par la porte (lien_chemin), un chemin de ce
 * site seulement ; sans lui, celui de l'inscription avec le code. null sans origine ni code.
 */
export function lienParrainage(origine: string | null, chemin: unknown, code: string | null): string | null {
  if (!origine) return null;
  const base = origine.replace(/\/+$/, "");
  if (typeof chemin === "string" && chemin.startsWith("/") && !chemin.startsWith("//")) return base + chemin;
  return codeValable(code) ? base + cheminInscription(code) : null;
}

/** Ce que la porte répond à la naissance avec un code : rattaché à son parrain, ou ignoré (inconnu, désactivé, le sien). */
export type IssueParrainage = "rattache" | "ignore";
export const issueParrainage = (v: unknown): IssueParrainage | null => (v === "rattache" || v === "ignore" ? v : null);

/** Ce que la création d'un client (admin) passe à l'écran suivant : ?parrainage=rattache ou ignore, sinon rien. */
export function suiteParrainage(v: unknown): string {
  const issue = issueParrainage(v);
  return issue ? `?parrainage=${issue}` : "";
}

const nombre = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const texte = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Le parrainage d'un titulaire (GET /parrainage de la porte du clone). */
export type VueParrainageClone = {
  code: string | null;
  lien_chemin: string | null;
  credits: { parrain: number | null; filleul: number | null };
  plafond: number | null;
  annee: { recompenses: number | null; restants: number | null };
  inscrits: number | null;
  recompenses: number | null;
  suspendu: boolean;
};

export function vueClone(v: unknown): VueParrainageClone {
  const o = objet(v);
  const credits = objet(o.credits);
  const annee = objet(o.annee);
  return {
    code: codeValable(o.code) ? o.code : null,
    lien_chemin: texte(o.lien_chemin),
    credits: { parrain: nombre(credits.parrain), filleul: nombre(credits.filleul) },
    plafond: nombre(o.plafond),
    annee: { recompenses: nombre(annee.recompenses), restants: nombre(annee.restants) },
    inscrits: nombre(o.inscrits),
    recompenses: nombre(o.recompenses),
    suspendu: o.suspendu === true,
  };
}

export type EtatParrainage = "inscrit" | "recompense" | "plafond" | "refuse";
const ETATS: readonly string[] = ["inscrit", "recompense", "plafond", "refuse"];
export const etatParrainage = (v: unknown): EtatParrainage | null => (typeof v === "string" && ETATS.includes(v) ? (v as EtatParrainage) : null);

/**
 * Le parrainage d'une entreprise (GET /atelier/clients/{id}/parrainage, docs/atelier.md) : son code, le message prêt à
 * envoyer (null quand le code est suspendu ou le parrainage fermé), le réglage (les montants, le plafond, actif), ses
 * nombres (inscrits : tous ceux rattachés à son code, quel que soit leur état), son parrain (son état seulement), s'il peut
 * encore saisir un code. POST .../parrainage/code et PUT .../parrain rendent la même vue.
 */
export type VueParrainageAtelier = {
  actif: boolean;
  code: string | null;
  message: string | null;
  suspendu: boolean;
  conversations: { parrain: number | null; filleul: number | null };
  plafond: number | null;
  annee: { recompenses: number | null; restants: number | null };
  inscrits: number | null;
  recompenses: number | null;
  parrain: { etat: EtatParrainage } | null;
  peut_saisir: boolean;
};

export function vueAtelier(v: unknown): VueParrainageAtelier {
  const o = objet(v);
  const r = objet(o.reglage);
  const annee = objet(o.annee);
  const etat = etatParrainage(objet(o.parrain).etat);
  return {
    actif: r.actif !== false,
    code: codeValable(o.code) ? o.code : null,
    message: texte(o.message),
    suspendu: o.suspendu === true,
    conversations: { parrain: nombre(r.conversations_parrain), filleul: nombre(r.conversations_filleul) },
    plafond: nombre(r.plafond_annuel),
    annee: { recompenses: nombre(annee.recompenses), restants: nombre(annee.restants) },
    inscrits: nombre(o.inscrits),
    recompenses: nombre(o.recompenses),
    parrain: etat ? { etat } : null,
    peut_saisir: o.peut_saisir === true,
  };
}

/** Un parrainage vu de MEGGA : des identifiants opaques (titulaires) ou des identifiants de clients, jamais un nom. */
export type LigneParrainage = {
  filleul: string;
  parrain: string | null;
  code: string | null;
  etat: EtatParrainage | null;
  motif: string | null;
  cree_le: string | null;
  paye_le: string | null;
};

/** Un instant de la porte ou de l'atelier (secondes ou millisecondes depuis 1970, ou texte ISO), en ISO ; sinon null. */
export function instantDe(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  if (typeof v === "string" && !Number.isNaN(Date.parse(v))) return new Date(v).toISOString();
  return null;
}

/** Le réglage du parrainage de l'atelier ; par défaut celui du dossier : actif, 100 et 100, plafond 10. */
export type ReglageParrainage = { actif: boolean; conversations_parrain: number; conversations_filleul: number; plafond_annuel: number };
export const REGLAGE_PAR_DEFAUT: ReglageParrainage = { actif: true, conversations_parrain: 100, conversations_filleul: 100, plafond_annuel: 10 };

const entier = (v: unknown, defaut: number) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : defaut);

export function reglageDe(v: unknown): ReglageParrainage {
  const o = objet(v);
  const d = REGLAGE_PAR_DEFAUT;
  return {
    actif: typeof o.actif === "boolean" ? o.actif : d.actif,
    conversations_parrain: entier(o.conversations_parrain, d.conversations_parrain),
    conversations_filleul: entier(o.conversations_filleul, d.conversations_filleul),
    plafond_annuel: entier(o.plafond_annuel, d.plafond_annuel),
  };
}

/** Les bornes d'un réglage envoyé par l'admin : des entiers, au plus 10 000 conversations et 1 000 parrainages par an. */
export function reglageValable(v: unknown): v is ReglageParrainage {
  const o = objet(v);
  const borne = (x: unknown, max: number) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max;
  return (
    Object.keys(o).length === 4 &&
    typeof o.actif === "boolean" &&
    borne(o.conversations_parrain, 10_000) &&
    borne(o.conversations_filleul, 10_000) &&
    borne(o.plafond_annuel, 1_000)
  );
}

/**
 * La vue de MEGGA (GET /interne/admin/parrainages de la porte, GET /atelier/parrainages) : les totaux (des nombres, chacun
 * sous son nom), les parrainages lisibles (les instants en secondes pour l'atelier, en millisecondes pour la porte), le
 * réglage (atelier seulement), et les codes suspendus quand la vue les donne (suspendus : [identifiants], ou codes :
 * [{ titulaire ou client, suspendu }]) ; sans eux, suspendus vaut null : l'état d'un code n'est pas connu.
 */
export type VueAdminParrainage = {
  totaux: Record<string, number>;
  lignes: LigneParrainage[];
  reglage: ReglageParrainage | null;
  suspendus: string[] | null;
};

export function vueAdmin(v: unknown): VueAdminParrainage {
  const o = objet(v);
  const totaux = Object.fromEntries(Object.entries(objet(o.totaux)).flatMap(([k, x]) => (nombre(x) === null ? [] : [[k, x as number]])));
  const brutes = Array.isArray(o.parrainages) ? o.parrainages : [];
  const lignes = brutes.flatMap((x): LigneParrainage[] => {
    const l = objet(x);
    const filleul = texte(l.filleul);
    if (!filleul) return [];
    return [{
      filleul,
      parrain: texte(l.parrain),
      code: texte(l.code),
      etat: etatParrainage(l.etat),
      motif: texte(l.motif),
      cree_le: instantDe(l.cree_le),
      paye_le: instantDe(l.paye_le),
    }];
  });
  const suspendus = Array.isArray(o.suspendus)
    ? o.suspendus.flatMap((x) => (texte(x) ? [x as string] : []))
    : Array.isArray(o.codes)
    ? o.codes.flatMap((x) => {
        const c = objet(x);
        const qui = texte(c.titulaire) ?? texte(c.client);
        return qui && c.suspendu === true ? [qui] : [];
      })
    : null;
  return { totaux, lignes, reglage: "reglage" in o ? reglageDe(o.reglage) : null, suspendus };
}

/** Les totaux refaits sur des lignes (un membre au périmètre limité ne voit que les siennes). */
export function totauxDe(lignes: readonly LigneParrainage[]): Record<string, number> {
  const compte = (e: EtatParrainage) => lignes.filter((l) => l.etat === e).length;
  return { inscrits: compte("inscrit"), recompenses: compte("recompense"), plafond: compte("plafond"), refuses: compte("refuse") };
}
