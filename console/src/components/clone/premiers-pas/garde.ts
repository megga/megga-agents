import { ENTETE_COMPTE, oublierPremiersPas, purgerPerimees } from "@/lib/clone-premiers-pas";

// Ce que l'onboarding garde dans le navigateur (lot 6), lu comme une source extérieure (useSyncExternalStore). Chaque onglet a
// sa copie, lue une fois et tenue à chaque écriture ; un autre onglet qui écrit ou efface la fait relire (l'événement
// storage, écouté pour toute la vie de la page, même quand l'onboarding est caché par Next) ; un effacement dans cet onglet
// (la déconnexion) la vide. Le stockage refusé (navigation privée, réglages) : la copie tient lieu de tout, pour cette page.

const ABONNES = new Set<() => void>();
const COPIE = new Map<string, string | null>();
const OUVERTS = new Set<string>();

export const prevenir = () => ABONNES.forEach((f) => f());

if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === null) COPIE.clear();
    else COPIE.delete(e.key);
    prevenir();
  });

/** S'abonner aux changements : le stockage, et l'adresse (Précédent, Suivant). */
export function suivre(f: () => void) {
  ABONNES.add(f);
  window.addEventListener("popstate", f);
  return () => {
    ABONNES.delete(f);
    window.removeEventListener("popstate", f);
  };
}

/** À la première lecture pour un compte, avant tout affichage : rien d'un autre compte ne reste, ni rien de périmé. */
function ouvrir(utilisateur: string) {
  if (OUVERTS.has(utilisateur)) return;
  OUVERTS.add(utilisateur);
  try {
    oublierPremiersPas(localStorage, utilisateur);
    purgerPerimees(localStorage, Date.now());
  } catch {
    // le stockage refusé : rien n'y est gardé
  }
}

/** Une valeur gardée pour ce compte (la copie de l'onglet). */
export function lire(cle: string, utilisateur: string): string | null {
  ouvrir(utilisateur);
  if (!COPIE.has(cle)) {
    let v: string | null = null;
    try {
      v = localStorage.getItem(cle);
    } catch {
      // refusé : rien de gardé
    }
    COPIE.set(cle, v);
  }
  return COPIE.get(cle) ?? null;
}

export function ecrire(cle: string, v: string) {
  COPIE.set(cle, v);
  try {
    localStorage.setItem(cle, v);
  } catch {
    // plein ou refusé : gardée dans la copie de l'onglet seulement
  }
  prevenir();
}

/** Effacer une valeur gardée (l'image d'un avatar quand une mascotte prend sa place). */
export function effacer(cle: string) {
  COPIE.set(cle, null);
  try {
    localStorage.removeItem(cle);
  } catch {
    // refusé : rien n'y était gardé
  }
  prevenir();
}

/** Tout oublier (la déconnexion, la suppression du compte) : le stockage et la copie de l'onglet. */
export function oublierGarde() {
  try {
    oublierPremiersPas(localStorage);
  } catch {
    // le stockage refusé : rien n'y était gardé
  }
  COPIE.clear();
  OUVERTS.clear();
  prevenir();
}

/** L'onglet quitte l'onboarding : une seule navigation, jamais relancée (chaque nouvel ordre annulerait la précédente). */
let partie = false;
export const enSortie = () => partie;
export function sortir(vers = "/clone") {
  if (partie) return;
  partie = true;
  window.location.replace(vers);
}

/**
 * L'onboarding fini (la construction finie, ou fini ailleurs) : le stockage vidé (les autres onglets le voient), mais pas la
 * copie de cet onglet, qui reste figé sur son écran jusqu'au départ, sans repasser par la question 1.
 */
export function quitter() {
  try {
    oublierPremiersPas(localStorage);
  } catch {
    // le stockage refusé : rien n'y était gardé
  }
  sortir("/clone");
}

/**
 * Un appel de l'onboarding au nom du compte de l'onglet (ENTETE_COMPTE). La session perdue, ou passée à un autre compte : le
 * logiciel (ou la connexion) prend la place de l'onglet. null sur une panne du réseau.
 */
export async function appeler(utilisateur: string, chemin: string, init: RequestInit = {}): Promise<Response | null> {
  const r = await fetch(chemin, { cache: "no-store", ...init, headers: { ...(init.headers as Record<string, string> | undefined), [ENTETE_COMPTE]: utilisateur } }).catch(() => null);
  if (r?.status === 401) sortir("/clone");
  return r;
}
