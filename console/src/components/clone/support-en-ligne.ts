import { compteOnglet, enteteCompte } from "./compte-onglet";

// « Contacter le support » (Réglages, Aide) : le panneau d'Intercom, par-dessus le logiciel. Son script ne se charge qu'au clic,
// une fois par page, et le titulaire n'y est dit que par le jeton que la console signe (api/clone/support), jamais en clair. Le
// panneau vit dans la page, hors de la fenêtre des Réglages : fermer les Réglages le laisse ouvert. Il part avec le compte :
// a-bientot.ts l'arrête et efface ce qu'il a gardé dans le navigateur.

type Messenger = ((geste: string, ...reste: unknown[]) => void) & { q?: unknown[] };
declare global {
  interface Window {
    Intercom?: Messenger;
  }
}

/** Le script, le jeton et l'ouverture, en tout : au-delà, le bouton ouvre l'e-mail. */
const DELAI_MS = 8_000;
/** Un jeton vaut une heure (lib/support-en-ligne.ts) : renouvelé avant, et au clic s'il a vieilli pendant une veille. */
const RENOUVELER_MS = 45 * 60_000;

/** Le Messenger démarré dans cette page : pour quel compte, l'heure de son jeton, son thème. */
let demarre: { compte: string | null; le: number; theme: string } | null = null;
let script: Promise<void> | null = null;
let renouvellement: ReturnType<typeof setInterval> | undefined;
let ouvert = false;
/** Ce que l'ouverture en cours attend ; le bouton qui l'a demandée, où le focus revient à la fermeture. */
let quandOuvert: (() => void) | null = null;
let bouton: HTMLElement | null = null;

const messenger: Messenger = (...a) => window.Intercom?.(...a);

/** Le thème affiché, dans les mots du Messenger (data-theme-clone, preferences.ts). */
function themeAffiche(): string {
  const t = document.documentElement.dataset.themeClone;
  return t === "sombre" ? "dark" : t === "systeme" ? "system" : "light";
}

async function lireAcces(signal?: AbortSignal): Promise<{ espace: string; jeton: string }> {
  const r = await fetch("/api/clone/support", { method: "POST", headers: enteteCompte(), signal });
  if (!r.ok) throw new Error(`support : ${r.status}`);
  return (await r.json()) as { espace: string; jeton: string };
}

function charger(espace: string): Promise<void> {
  script ??= new Promise((fini, rate) => {
    const s = document.createElement("script");
    s.src = `https://widget.intercom.io/widget/${espace}`;
    s.onerror = () => {
      script = null;
      s.remove();
      rate(new Error("support : script refusé"));
    };
    // Arrivé, il peut ne pas démarrer (un navigateur trop ancien) : l'e-mail tout de suite, sans attendre le délai.
    s.onload = () => (window.Intercom ? fini() : rate(new Error("support : script inerte")));
    document.head.append(s);
  });
  return script;
}

/** La croix du panneau : le focus revient au bouton s'il est encore à l'écran, sauf si la personne écrit déjà ailleurs. */
function surFermeture() {
  ouvert = false;
  const ailleurs = document.activeElement?.matches("input, textarea, select, [contenteditable]");
  if (bouton?.getClientRects().length && !ailleurs) bouton.focus({ preventScroll: true });
}

function surOuverture() {
  ouvert = true;
  quandOuvert?.();
}

/** Redémarrer avec un jeton neuf un Messenger déjà démarré ne fait que le mettre à jour. */
function demarrer({ espace, jeton }: { espace: string; jeton: string }) {
  if (!demarre) effacerTraces();
  const theme = themeAffiche();
  demarre = { compte: compteOnglet(), le: Date.now(), theme };
  messenger("boot", {
    api_base: "https://api-iam.intercom.io",
    app_id: espace,
    intercom_user_jwt: jeton,
    hide_default_launcher: true,
    theme_mode: theme,
    language_override: "fr",
  });
  messenger("onShow", surOuverture);
  messenger("onHide", surFermeture);
  clearInterval(renouvellement);
  renouvellement = setInterval(() => void renouveler(), RENOUVELER_MS);
}

async function renouveler() {
  const acces = await lireAcces().catch(() => null);
  if (!acces || !demarre || demarre.compte !== compteOnglet()) return;
  demarre.le = Date.now();
  messenger("update", { intercom_user_jwt: acces.jeton });
}

async function ouvrir(signal: AbortSignal) {
  if (demarre && demarre.compte !== compteOnglet()) oublierSupport();
  if (!demarre || Date.now() - demarre.le >= RENOUVELER_MS) {
    const acces = await lireAcces(signal);
    await charger(acces.espace);
    if (signal.aborted) return;
    demarrer(acces);
  } else if (demarre.theme !== themeAffiche()) {
    demarre.theme = themeAffiche();
    messenger("update", { theme_mode: demarre.theme });
  }
  await new Promise<void>((fini) => {
    quandOuvert = fini;
    messenger("show");
  });
}

/** Ouvre le support ; `depuis` retrouve le focus à la fermeture. False : pas ouvert à temps, et il ne s'ouvrira pas plus tard. */
export async function ouvrirSupport(depuis: HTMLElement): Promise<boolean> {
  bouton = depuis;
  if (ouvert) {
    messenger("show");
    return true;
  }
  if (!navigator.onLine) return false;
  const arret = new AbortController();
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<never>((_, rate) => {
    minuteur = setTimeout(() => {
      arret.abort();
      rate(new Error("support : délai dépassé"));
    }, DELAI_MS);
  });
  try {
    await Promise.race([ouvrir(arret.signal), delai]);
    return true;
  } catch {
    oublierSupport();
    return false;
  } finally {
    clearTimeout(minuteur);
  }
}

/** Arrête le Messenger s'il est chargé, et efface ce qu'il a gardé, même si cette page ne l'a pas ouvert. Ne lève jamais. */
export function oublierSupport(): void {
  clearInterval(renouvellement);
  demarre = null;
  ouvert = false;
  quandOuvert = null;
  bouton = null;
  try {
    // Pas encore arrivé, il garde les gestes en file : sans eux, il ne s'ouvre pas en retard.
    if (window.Intercom?.q) window.Intercom.q.length = 0;
    messenger("shutdown");
  } catch {
    // un script tiers en panne ne retient pas un départ
  }
  effacerTraces();
}

/** Les cookies « intercom-* » (posés sur l'hôte ou sur un domaine parent) et les clés « intercom.* » des deux stockages. */
function effacerTraces(): void {
  try {
    const hote = location.hostname.split(".");
    const domaines = ["", ...hote.slice(1).map((_, i) => `; domain=.${hote.slice(i).join(".")}`)];
    for (const c of document.cookie.split(";")) {
      const nom = c.split("=")[0].trim();
      if (nom.startsWith("intercom-")) for (const d of domaines) document.cookie = `${nom}=; path=/; max-age=0${d}`;
    }
  } catch {
    // les cookies refusés : il n'y en a pas
  }
  for (const stockage of [() => localStorage, () => sessionStorage]) {
    try {
      const s = stockage();
      const cles = Array.from({ length: s.length }, (_, i) => s.key(i));
      for (const cle of cles) if (cle?.startsWith("intercom.")) s.removeItem(cle);
    } catch {
      // le stockage refusé : rien n'y est gardé
    }
  }
}
