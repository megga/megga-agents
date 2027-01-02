import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { compteOnglet } from "./compte-onglet";

// « Contacter le support » (l'Aide d'un clone, et celle de l'espace d'une entreprise) : le panneau d'Intercom, par-dessus
// l'écran. Son script ne se charge qu'au clic, une fois par page, et le client n'y est dit que par le jeton que la console signe
// (api/clone/support, api/accueil/[client]/support), jamais en clair. Le panneau vit dans la page, hors de la fenêtre des
// Réglages : la fermer le laisse ouvert. Il part avec le compte, à toute sortie (oublierSaisie, etats.tsx), quand la session
// expire ou que l'accès est retiré, et à l'arrivée d'un autre compte (coquille.tsx).

type Messenger = ((geste: string, ...reste: unknown[]) => void) & { q?: unknown[] };
declare global {
  interface Window {
    Intercom?: Messenger;
  }
}

/** Qui ouvre le support, et la route de son jeton. */
export type Demandeur = { compte: string | null; route: string };
const ROUTE_CLONE = "/api/clone/support";

/** Le script, le jeton et l'ouverture, en tout : au-delà, le bouton ouvre l'e-mail. */
const DELAI_MS = 8_000;
/** Un jeton vaut une heure (lib/support-en-ligne.ts) : renouvelé avant, et au clic s'il a vieilli pendant une veille. */
const RENOUVELER_MS = 45 * 60_000;
/** Le cookie du Messenger, sept jours sinon : pas plus que le jeton. */
const SESSION_MS = 3_600_000;

/** Le Messenger démarré dans cette page : pour qui, l'heure de son jeton, son thème. */
let demarre: (Demandeur & { le: number; theme: string }) | null = null;
let script: Promise<void> | null = null;
let renouvellement: ReturnType<typeof setInterval> | undefined;
let ouvert = false;

/** Ouvert depuis l'espace d'une entreprise, la page lui laisse sa place (espace.css, .esp-zone) ; dans un clone, il la recouvre. */
function poserOuvert(o: boolean) {
  ouvert = o;
  const marques = document.documentElement.dataset;
  if (o && demarre && demarre.route !== ROUTE_CLONE) marques.supportEspace = "";
  else delete marques.supportEspace;
}
/** L'ouverture en cours, et son compte : un second clic l'attend, un départ l'arrête. */
let enCours: { compte: string | null; arret: AbortController; issue: Promise<boolean> } | null = null;
/** Ce que l'ouverture en cours attend ; le bouton qui l'a demandée, où le focus revient à la fermeture. */
let quandOuvert: (() => void) | null = null;
let bouton: HTMLElement | null = null;

const messenger: Messenger = (...a) => window.Intercom?.(...a);

/** Le thème affiché, dans les mots du Messenger : celui du logiciel, ou celui de la console (app/layout.tsx). */
function themeAffiche(route: string): string {
  const { theme, themeClone: t } = document.documentElement.dataset;
  if (route !== ROUTE_CLONE) return theme === "douce" ? "dark" : "light";
  return t === "sombre" ? "dark" : t === "systeme" ? "system" : "light";
}

/** La session fermée, l'accès retiré ou le support débranché : le panneau ne reste pas ouvert. */
class Refuse extends Error {}

async function lireAcces({ compte, route }: Demandeur, signal?: AbortSignal): Promise<{ espace: string; jeton: string }> {
  const r = await fetch(route, { method: "POST", headers: compte ? { [ENTETE_COMPTE]: compte } : {}, signal });
  if ([401, 403, 404].includes(r.status)) throw new Refuse(`support : ${r.status}`);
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
  poserOuvert(false);
  const ailleurs = document.activeElement?.matches("input, textarea, select, [contenteditable]");
  if (bouton?.getClientRects().length && !ailleurs) bouton.focus({ preventScroll: true });
}

function surOuverture() {
  poserOuvert(true);
  quandOuvert?.();
}

/** Redémarrer avec un jeton neuf un Messenger déjà démarré ne fait que le mettre à jour. */
function demarrer({ espace, jeton }: { espace: string; jeton: string }, qui: Demandeur) {
  const theme = themeAffiche(qui.route);
  demarre = { ...qui, le: Date.now(), theme };
  messenger("boot", {
    api_base: "https://api-iam.intercom.io",
    app_id: espace,
    intercom_user_jwt: jeton,
    hide_default_launcher: true,
    theme_mode: theme,
    language_override: "fr",
    session_duration: SESSION_MS,
    // Sinon le titre de l'onglet, qui peut porter le nom du clone.
    page_title: "MEGGA",
  });
  messenger("onShow", surOuverture);
  messenger("onHide", surFermeture);
  clearInterval(renouvellement);
  renouvellement = setInterval(() => void renouveler(), RENOUVELER_MS);
}

/** Un jeton neuf, ou l'arrêt s'il est refusé. Une panne passe : le suivant sera demandé. */
async function renouveler() {
  const d = demarre;
  if (!d) return;
  try {
    const acces = await lireAcces(d);
    if (demarre !== d) return;
    d.le = Date.now();
    messenger("update", { intercom_user_jwt: acces.jeton });
  } catch (e) {
    if (e instanceof Refuse && demarre === d) oublierSupport();
  }
}

async function ouvrir(qui: Demandeur, signal: AbortSignal) {
  if (!demarre || Date.now() - demarre.le >= RENOUVELER_MS) {
    const acces = await lireAcces(qui, signal);
    await charger(acces.espace);
    if (signal.aborted) return;
    demarrer(acces, qui);
  } else {
    const theme = themeAffiche(qui.route);
    if (demarre.theme !== theme) {
      demarre.theme = theme;
      messenger("update", { theme_mode: theme });
    }
    // Rouvert sans attendre, mais la session se vérifie : elle a pu être fermée d'un autre appareil.
    void renouveler();
  }
  await new Promise<void>((fini) => {
    quandOuvert = fini;
    messenger("show");
  });
}

async function tenter(qui: Demandeur, arret: AbortController): Promise<boolean> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const arrete = new Promise<never>((_, rate) => {
    arret.signal.addEventListener("abort", () => rate(new Error("support : arrêté")));
    minuteur = setTimeout(() => arret.abort(), DELAI_MS);
  });
  try {
    await Promise.race([ouvrir(qui, arret.signal), arrete]);
    return true;
  } catch {
    // Un départ l'a arrêtée et a tout effacé : l'e-mail n'a pas à s'ouvrir.
    if (enCours?.arret !== arret) return true;
    oublierSupport();
    return false;
  } finally {
    clearTimeout(minuteur);
    if (enCours?.arret === arret) enCours = null;
  }
}

/** Ouvre le support ; `depuis` retrouve le focus à la fermeture. False : pas ouvert à temps, et il ne s'ouvrira pas plus tard. */
export async function ouvrirSupport(depuis: HTMLElement, qui: Demandeur = { compte: compteOnglet(), route: ROUTE_CLONE }): Promise<boolean> {
  oublierSupportDesAutres(qui.compte);
  bouton = depuis;
  if (ouvert) {
    messenger("show");
    return true;
  }
  if (enCours) return enCours.issue;
  if (!navigator.onLine) return false;
  const arret = new AbortController();
  const ouverture = { compte: qui.compte, arret, issue: Promise.resolve(false) };
  enCours = ouverture;
  ouverture.issue = tenter(qui, arret);
  return ouverture.issue;
}

/** Le support d'un autre compte et toute trace d'avant cette page ; celui que ce compte a ouvert ici reste. */
export function oublierSupportDesAutres(compte: string | null): void {
  if ((demarre ?? enCours)?.compte !== compte) oublierSupport();
}

/** Arrête le Messenger s'il est chargé, et efface ce qu'il a gardé, même si cette page ne l'a pas ouvert. Ne lève jamais. */
export function oublierSupport(): void {
  clearInterval(renouvellement);
  const arret = enCours?.arret;
  enCours = null;
  arret?.abort();
  demarre = null;
  if (ouvert) poserOuvert(false);
  quandOuvert = null;
  bouton = null;
  try {
    // En s'arrêtant, il réécrit dans l'onglet le message commencé : effacé de nouveau quand la page s'en va.
    window.addEventListener("pagehide", effacerTraces, { once: true });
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
