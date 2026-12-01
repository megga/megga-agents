"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { Erreur } from "@/components/clone/erreur";
import { ActionsFenetre, Fenetre } from "@/components/clone/fenetre";
import { flechesRadio, Glisse } from "@/components/clone/glisse";
import { BOUTON, BOUTON2_FEN, GROUPE, GROUPE_TITRE, R_CARTE, R_LIGNE, R_PETIT, R_TXT, R_VAL } from "@/components/clone/styles";
import { FenetrePreuve } from "@/components/compte/preuve";
import { centimesDuCredit, estAbonne, OFFRES, type Offre, type Paiement, parMoisDeLAnnee, prix, prixDuPaquet, type Rythme, usageDe, usageLisible } from "@/lib/clone-paiement";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { Confirmer, lireJson, OCCUPE, useRelecture } from "../gestes";
import { Inter } from "./general";

// Réglages, Forfait et crédits (lot 3 de l'audit, 3.4 ; la toile, Reglages) : l'abonnement en tête, selon son état, et son
// geste ; les offres, avec la bascule Mensuel ou Annuel ; les crédits épuisés d'un abonné (acheter, continuer à l'usage, le
// plafond du mois). La carte, les factures, le changement d'offre et la résiliation passent par le portail de Stripe (Q2) :
// les boutons qui ouvrent Stripe portent une flèche. Sans abonnement, « Choisir » mène à la page de paiement ; hors de
// Suisse et sans essai, la demande de commencer tout de suite vient d'abord (conditions § 10).
// Payer se confirme (« Commencer maintenant », la fenêtre d'achat, allumer l'usage) ; un choix s'applique au clic (le
// plafond, éteindre l'usage). Ce que la porte garde au plancher (payer avec la carte enregistrée, ouvrir le portail, allumer
// l'usage, relever le plafond) attend une preuve d'identité récente : son refus ouvre la fenêtre de la preuve, comme dans
// À valider, puis le geste repart seul. Le parrainage de la toile attend son invitation par e-mail (la porte ne l'a pas).

const F = TC.forfait;
const NOMS = TC.essai.noms;
const RYTHMES = ["mois", "an"] as const;

/** La flèche des boutons qui ouvrent Stripe (la toile, .ar-ext). */
export function Fleche() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="-mr-0.5 size-3.5 flex-none">
      <path d="M8 16L16 8M9.5 8H16v6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Coche({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`size-4 flex-none ${className}`}>
      <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Les emojis de la toile (Fluent) : une pousse pour Plus, une fusée pour Pro, un diamant pour Ultra. */
function EmojiOffre({ offre }: { offre: Offre }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="size-[22px] flex-none">
      {offre === "plus" && (
        <g fill="none">
          <path fill="#86d72f" d="M22.39 6.45c-2.29 0-4.32 1.08-5.63 2.75v-.47h-.01A7.155 7.155 0 0 0 9.61 2H2c0 3.95 3.2 7.15 7.15 7.15h5.19v12.46h2.42v-8h6.09c3.95 0 7.15-3.2 7.15-7.15h-7.61z" />
          <path fill="#6d4534" d="M15.55 21a8.99 8.99 0 0 0-8.99 8.99h17.99c0-4.965-4.025-8.99-9-8.99" />
        </g>
      )}
      {offre === "pro" && (
        <g fill="none">
          <path fill="#ca0b4a" d="M29.2 2.95c-.947-.947-2.7-.998-3.818-.425c-.913.314-1.874.667-2.854 1.063l.01.01c-2.575 1.095-6.427 3.04-9.51 5.902c-2.164 2.01-3.404 3.556-4.235 4.965l-5.298 1.95a1 1 0 0 0-.362 1.646l11.138 11.137a1 1 0 0 0 1.645-.362l2.204-5.986c1.608-.958 3.223-2.165 4.908-3.85c2.39-2.39 4.366-6.56 5.513-9.357l.009.008c.4-.99.758-1.961 1.074-2.883c.573-1.118.74-2.654-.424-3.818" />
          <path fill="#f4f4f4" d="M23.299 4.365c-2.517 1.04-6.478 2.978-9.59 5.868c-2.015 1.87-3.172 3.294-3.94 4.55c-.769 1.255-1.175 2.38-1.663 3.74l-.002.007c-.17.474-.35.977-.559 1.514l4.556 4.556c3.602-1.48 6.74-2.828 10.22-6.307c2.351-2.352 4.339-6.642 5.454-9.421z" />
          <path fill="#9b9b9b" d="M24.528 11.25a3.25 3.25 0 1 1-6.5 0a3.25 3.25 0 0 1 6.5 0" />
          <path fill="#83cbff" d="M23.528 11.25a2.25 2.25 0 1 1-4.5 0a2.25 2.25 0 0 1 4.5 0" />
          <path fill="#ff8257" d="M2.451 29.61C1.744 28.905 2.028 24 4.528 23c0 0 2.5-1 4.11.6c1.612 1.601.89 3.4.89 3.4c-.707 2.121-3.718 2.965-4.071 2.61c-.195-.194.156-.55 0-.706c-.157-.157-.398.022-1.06.353c-.472.236-1.663.637-1.946.354" />
          <path fill="#533566" d="M6.088 21.06a1.5 1.5 0 0 1 2.122 0l3.535 3.536a1.5 1.5 0 1 1-2.121 2.122l-3.536-3.536a1.5 1.5 0 0 1 0-2.121" />
          <path fill="#f92f60" d="M15.535 18.722c.442-1.2-.725-2.368-1.926-1.926l-7.114 2.619a1 1 0 0 0-.362 1.646l5.138 5.137a1 1 0 0 0 1.645-.362z" />
        </g>
      )}
      {offre === "ultra" && (
        <g fill="none">
          <path fill="#00a6ed" d="M24.21 7.9H7.79a.54.54 0 0 0-.42.21L2.15 15a.52.52 0 0 0 0 .67L15.59 29.9a.52.52 0 0 0 .76 0l13.44-14.23a.52.52 0 0 0 0-.67l-5.16-6.89a.54.54 0 0 0-.42-.21" />
          <path fill="#1c5cd7" d="M15.594 29.902c.156.166.333.176.402.16l.017-.097V13.996H2.91c-.2.266-.632.837-.754.996c-.152.2-.254.418 0 .688z" />
          <path fill="#0084ce" d="M15.996 7.9H7.79a.54.54 0 0 0-.42.21l-4.837 6.385c-.202.259-.406.712.501.712c3.37.002 6.156.009 8.106.009c1.046-1.566 2.724-4.077 4.856-7.316" />
          <path fill="#aeddff" d="m16 30.059l-4.86-14.83h9.72z" />
          <path fill="#26eafc" d="M24.047 7.9h-8.031v7.298h13.883a.6.6 0 0 0-.1-.197c-.094-.134-4.983-6.642-5.1-6.806s-.328-.295-.652-.295" />
          <path fill="#b4f6fc" d="m16 7.9l2.43 3.67l2.43 3.66h-9.72l2.43-3.66z" />
        </g>
      )}
    </svg>
  );
}

/** Les emojis des rubriques d'une offre : des étincelles pour le clone, un bouclier pour le service. */
function EmojiRubrique({ rubrique }: { rubrique: "clone" | "service" }) {
  return rubrique === "clone" ? (
    <svg viewBox="0 0 32 32" aria-hidden className="size-[18px] flex-none">
      <path
        fill="#F9C23C"
        d="M10.52 7.052a1.17 1.17 0 0 1-.639-.636L8.93 4.257c-.178-.343-.69-.343-.858 0l-.952 2.16a1.28 1.28 0 0 1-.638.635l-1.214.524a.462.462 0 0 0 0 .838l1.214.524c.293.121.523.353.638.636l.952 2.169c.178.343.69.343.858 0l.952-2.17c.126-.282.356-.504.638-.635l1.214-.524a.462.462 0 0 0 0-.838zm15.054 6.503a3.73 3.73 0 0 1-1.922-1.977L20.79 4.81a1.432 1.432 0 0 0-2.58 0l-2.863 6.768a3.8 3.8 0 0 1-1.921 1.977l-3.622 1.64c-1.072.53-1.072 2.08 0 2.61l3.622 1.64a3.74 3.74 0 0 1 1.922 1.977l2.862 6.768a1.432 1.432 0 0 0 2.58 0l2.863-6.768a3.8 3.8 0 0 1 1.921-1.977l3.622-1.64c1.072-.53 1.072-2.08 0-2.61zM8.281 20.33c.16.392.454.696.822.872l1.55.725a.646.646 0 0 1 0 1.146l-1.55.725c-.368.176-.661.49-.822.872l-1.228 2.977a.61.61 0 0 1-1.106 0L4.72 24.67a1.66 1.66 0 0 0-.822-.872l-1.55-.725a.646.646 0 0 1 0-1.146l1.55-.725c.368-.176.661-.49.822-.872l1.228-2.977a.61.61 0 0 1 1.106 0z"
      />
    </svg>
  ) : (
    <svg viewBox="0 0 32 32" aria-hidden className="size-[18px] flex-none">
      <g fill="none">
        <path fill="#E6E6E6" d="M12.096 2a2.78 2.78 0 0 0-1.9.694c-.837.75-.724 1.467-1.471 2.521A2.9 2.9 0 0 1 6.833 6.53l-.03.007a2.63 2.63 0 0 0-1.921 2.356c-.65 5.089 1.1 13 5.322 17.331a24.4 24.4 0 0 0 3.749 2.919a6.53 6.53 0 0 0 4.259 0a22.6 22.6 0 0 0 3.77-2.922c4.087-4.192 5.983-12.138 5.322-17.33a2.59 2.59 0 0 0-1.951-2.364a2.9 2.9 0 0 1-1.892-1.315c-.676-.954-.667-1.8-1.471-2.52a2.78 2.78 0 0 0-1.9-.695z" />
        <path fill="#AEDDFF" d="M20.009 3.5H16l-3.214 12.419L16 28.5c2 0 2-.5 4-2c0 0 6.5-4.5 6-17c0 0 .002-1.25-1-1.5c-2.5-.5-3.5-3.5-3.5-3.5c-.132-.334-.5-1-1.491-1" />
        <path fill="#00A6ED" d="M12.019 3.5h4.008v25c-2 0-2-.5-4-2c0 0-6.5-4.5-6-17c0 0-.002-1.25 1-1.5c2.5-.5 3.5-3.5 3.5-3.5c.132-.334.5-1 1.492-1" />
      </g>
    </svg>
  );
}

export const rien = () => () => {};
const annee = (fuseau: string, ms: number) => new Intl.DateTimeFormat("fr-CH", { year: "numeric", timeZone: fuseau }).format(ms);
/**
 * Le fuseau du navigateur et l'année en cours, lus dans le navigateur seulement : le serveur rend les dates en UTC, sans
 * l'année (il ne lit pas l'heure), puis le navigateur les redit à son fuseau.
 */
export function lireFuseau(): string {
  const fuseau = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${fuseau}|${annee(fuseau, Date.now())}`;
}

/**
 * Un jour à la française, au fuseau donné : « 6 décembre », « 1er décembre », et l'année quand ce n'est pas l'année en cours
 * (« 16 novembre 2027 ») ; sans année en cours connue, jamais l'année.
 */
export function dateDuJour(ms: number, fuseau: string, anneeEnCours: string | null): string {
  const autre = anneeEnCours !== null && annee(fuseau, ms) !== anneeEnCours;
  const t = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", ...(autre ? { year: "numeric" } : {}), timeZone: fuseau }).format(ms);
  // D'un seul tenant (l'espace insécable, comme les dates de la page Utilisation).
  return t.replace(/\s/g, " ").replace(/^1(?= )/, "1er");
}

/** La réponse d'un geste : son statut (0 sans réponse) et son corps. */
async function poster(geste: string, corps: unknown): Promise<{ statut: number; c: Record<string, unknown> }> {
  const r = await fetch(`/api/clone/paiement/${geste}`, { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) }).catch(() => null);
  return { statut: r?.status ?? 0, c: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

const texteDe = (c: Record<string, unknown>) => (typeof c.erreur === "string" ? c.erreur : TC.erreurGenerale);

type Ou = "abonnement" | "offres" | "credits";
/** fige : un achat dont l'issue est inconnue (la réponse perdue) ; son paquet et sa clé restent, pour ne jamais payer deux fois. */
type Achat = { paquet: number; toutDeSuite: boolean; cle: string; fige: boolean; envoi: boolean; erreur: string | null };
type Paie = { offre: Offre; an: boolean; toutDeSuite: boolean; envoi: boolean; erreur: string | null };

/** La case de la demande de commencer tout de suite (la toile, .ar-case). */
function CaseToutDeSuite({ coche, basculer }: { coche: boolean; basculer: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={coche} onClick={basculer} className="flex items-start gap-2.5 px-0.5 pt-1 text-left text-[14px] leading-5 text-c-texte">
      <span className={`mt-px grid size-[18px] flex-none place-items-center rounded-[6px] ${coche ? "bg-c-accent" : "bg-c-champ-5"}`}>
        {coche && (
          <svg viewBox="0 0 24 24" aria-hidden className="size-[11px] text-white">
            <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span>{TC.essai.toutDeSuite}</span>
    </button>
  );
}

/** Le geste principal d'une fenêtre qui attend un accord : dit éteint, il ne part pas. */
const PRINCIPAL = `${BOUTON} aria-disabled:cursor-default aria-disabled:opacity-45`;

/** Une ligne de l'abonnement : son nom, où il en est, et son geste (plein pour payer, la flèche quand il ouvre Stripe). */
type GesteLigne = { libelle: string; plein?: boolean; externe?: boolean; agir: () => void };
type LigneAbonnement = { texte: string; valeur?: string | null; bouton?: GesteLigne };

function BoutonLigne({ libelle, plein, externe, agir, occupe }: GesteLigne & { occupe: boolean }) {
  return (
    <button type="button" aria-disabled={occupe} onClick={() => !occupe && agir()} className={`${plein ? BOUTON : R_PETIT} ${OCCUPE}`}>
      {libelle}
      {externe && <Fleche />}
    </button>
  );
}

/**
 * Ce que l'abonnement permet ici : acheter (un abonné à jour), régler l'usage (un abonné), commencer maintenant (l'essai aux
 * crédits épuisés). Calculé au rendu, et sur l'abonnement relu avant d'ouvrir un geste qui fait payer.
 */
function droits(p: Paiement) {
  const abonne = estAbonne(p) && !!p.offre && p.prixCredit !== null;
  return {
    peutAcheter: abonne && p.etat === "actif" && p.paquets.length > 0,
    peutUsage: abonne && p.plafonds.length > 0,
    essaiEpuise: p.etat === "essai" && !p.arret && p.attente === "essai",
  };
}

/** Les issues d'un achat qu'on connaît (payé, refusé, rien de pris) ; toute autre (le réseau, un délai, la porte) est inconnue. */
const ISSUE_CONNUE = new Set([200, 400, 401, 402, 403, 404, 409]);

export function EcranForfait({ initial, facteurs, acheterDAbord = false }: { initial: Paiement; facteurs: Facteurs; acheterDAbord?: boolean }) {
  const [p, setP] = useState(initial);
  const relire = useRelecture<Paiement>("/api/clone/paiement", setP);
  const [an, setAn] = useState(initial.rythme === "an");
  // Le geste en route : chaque bouton du paiement attend (aria-disabled), le focus reste où il est.
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<{ ou: Ou; texte: string } | null>(null);
  const [achat, setAchat] = useState<Achat | null>(null);
  const [paie, setPaie] = useState<Paie | null>(null);
  const [confirmer, setConfirmer] = useState<"maintenant" | "usage" | null>(null);
  // La fenêtre de la preuve d'identité : les facteurs lus par la route, et le geste qui repart après elle.
  const [preuve, setPreuve] = useState<{ facteurs: Facteurs; refaire: () => Promise<void> } | null>(null);
  // Un achat parti sans issue connue : rouvrir la fenêtre le reprend (mêmes crédits, même clé : Stripe le reconnaît).
  const enSuspens = useRef<{ credits: number; cle: string } | null>(null);
  const [fuseau, anneeEnCours = null] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const date = (ms: number) => dateDuJour(ms, fuseau, anneeEnCours);

  // Revenu de Stripe par « Retour », la page reprise du cache du navigateur : les boutons se rallument et l'état se relit.
  useEffect(() => {
    const reprise = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setOccupe(false);
      setPaie(null);
      setAchat((a) => (a?.envoi ? null : a));
      void relire();
    };
    window.addEventListener("pageshow", reprise);
    return () => window.removeEventListener("pageshow", reprise);
  }, [relire]);

  const demanderPreuve = useCallback(
    (c: Record<string, unknown>, refaire: () => Promise<void>) => {
      const f = c.facteurs as Partial<Facteurs> | undefined;
      setPreuve({ facteurs: f && typeof f.cle === "boolean" && typeof f.code === "boolean" ? { cle: f.cle, code: f.code } : facteurs, refaire });
    },
    [facteurs],
  );

  /** Ce que tout geste fait d'un refus : la preuve demandée (une fois), l'écran relu, ou la phrase dite à sa place. */
  async function refus(statut: number, c: Record<string, unknown>, ou: Ou, refaire: (() => Promise<void>) | null): Promise<void> {
    if (statut === 401) return window.location.reload();
    if (statut === 403 && c.preuve === true && refaire) return demanderPreuve(c, refaire);
    // L'abonnement a changé ailleurs (un autre onglet, Stripe) : l'écran se relit.
    if (statut === 409) return relire();
    setErreur({ ou, texte: texteDe(c) });
  }

  /** Vers une page de Stripe : le portail, la facture à payer, la page de paiement. Le bouton attend jusqu'au départ. */
  async function versStripe(geste: "portail" | "facture" | "commencer", corps: Record<string, unknown>, ou: Ou, apresPreuve = false): Promise<void> {
    if (occupe && !apresPreuve) return;
    setErreur(null);
    setOccupe(true);
    const { statut, c } = await poster(geste, corps);
    // Plus de facture à payer chez Stripe : l'écran se relit ; payée ailleurs, c'est fini ; toujours impayé ou en pause (une
    // facture classée par Stripe), le portail, pour la carte et les factures.
    if (geste === "facture" && statut === 409 && !apresPreuve) {
      const q = await relireValeur();
      setOccupe(false);
      if (q && (q.etat === "impaye" || q.etat === "pause")) return versStripe("portail", { flux: "carte" }, ou);
      return;
    }
    if (statut === 200 && typeof c.url === "string") {
      // L'essai promis n'est plus le même (une place partie, une carte déjà servie) : l'écran se relit, sans aller chez Stripe.
      if (geste === "commencer" && c.essai !== p.essaiPossible) {
        setOccupe(false);
        setPaie(null);
        return relire();
      }
      return window.location.assign(c.url);
    }
    setOccupe(false);
    if (geste === "commencer" && c.champ === "tout_de_suite") return relire();
    await refus(statut, c, ou, apresPreuve ? null : () => versStripe(geste, corps, ou, true));
  }

  /** « Commencer maintenant » (confirmé) : l'essai finit, le premier mois se paie avec la carte enregistrée. */
  async function maintenant(apresPreuve = false): Promise<void> {
    if (occupe && !apresPreuve) return;
    setErreur(null);
    setOccupe(true);
    const { statut, c } = await poster("maintenant", {});
    setOccupe(false);
    if (statut === 200) return relire();
    await refus(statut, c, "abonnement", apresPreuve ? null : () => maintenant(true));
  }

  /** Régler l'usage : la vue suit le geste tout de suite, et revient en arrière s'il n'aboutit pas. */
  async function regler(corps: { actif?: boolean; plafond?: number | null }, apresPreuve = false): Promise<void> {
    if (occupe && !apresPreuve) return;
    setErreur(null);
    setOccupe(true);
    const avant = p.usage;
    setP((x) => ({
      ...x,
      usage: { ...x.usage, ...(corps.actif !== undefined ? { actif: corps.actif } : {}), ...(corps.plafond !== undefined ? { plafond: corps.plafond === null ? null : corps.plafond * 100 } : {}) },
    }));
    const { statut, c } = await poster("usage", corps);
    setOccupe(false);
    if (statut === 200) {
      // Une réponse qui ne se lit pas : l'écran se relit plutôt que de croire « Aucun ».
      if (!usageLisible(c.usage)) return relire();
      const usage = usageDe(c.usage);
      return setP((x) => ({ ...x, usage }));
    }
    setP((x) => ({ ...x, usage: avant }));
    await refus(statut, c, "credits", apresPreuve ? null : () => regler(corps, true));
  }

  /** L'abonnement relu, rendu (null sur une panne : l'écran garde le sien). */
  async function relireValeur(): Promise<Paiement | null> {
    const v = await lireJson<Paiement>("/api/clone/paiement");
    if (v) setP(v);
    return v;
  }

  /**
   * Ouvrir un geste qui fait payer : l'abonnement relu d'abord (une offre changée ailleurs change le prix dit), puis la
   * fenêtre ou la confirmation, seulement si l'abonnement relu la permet encore.
   */
  async function apresRelecture(ouvrir: (q: Paiement) => void): Promise<void> {
    if (occupe) return;
    setOccupe(true);
    const q = (await relireValeur()) ?? p;
    setOccupe(false);
    ouvrir(q);
  }

  function ouvrirAchat() {
    void apresRelecture((q) => {
      if (!droits(q).peutAcheter) return;
      // Un achat en suspens dont les crédits ne sont plus proposés est oublié (sa clé n'irait qu'avec eux).
      const s = enSuspens.current;
      const k = s ? q.paquets.indexOf(s.credits) : -1;
      if (s && k < 0) enSuspens.current = null;
      setAchat({ paquet: Math.max(0, k), toutDeSuite: false, cle: s && k >= 0 ? s.cle : crypto.randomUUID(), fige: k >= 0, envoi: false, erreur: null });
    });
  }

  // Venu de « Acheter des crédits » de la conversation : la fenêtre d'achat, une fois, puis l'adresse sans le paramètre.
  const acheterUneFois = useRef(acheterDAbord);
  useEffect(() => {
    if (!acheterUneFois.current) return;
    acheterUneFois.current = false;
    window.history.replaceState(null, "", window.location.pathname);
    const t = window.setTimeout(ouvrirAchat, 0);
    return () => window.clearTimeout(t);
  });

  /** Un autre paquet : une autre clé (Stripe refuse une clé déjà vue avec d'autres montants) ; jamais pour un achat en suspens. */
  const choisirPaquet = (a: Achat, k: number) => {
    if (a.fige || a.envoi || k === a.paquet) return;
    setAchat({ ...a, paquet: k, cle: crypto.randomUUID(), erreur: null });
  };

  /**
   * Payer les crédits choisis, sous la clé de la fenêtre. Sans réponse (le réseau, la porte, Stripe en délai), la clé et le
   * paquet restent, même fenêtre fermée : un nouvel essai retombe sur le même achat. Une carte refusée n'a rien pris : une
   * nouvelle clé, pour un vrai nouvel essai.
   */
  async function acheter(a: Achat, apresPreuve = false): Promise<void> {
    const credits = p.paquets[a.paquet];
    if (!credits || (a.envoi && !apresPreuve) || (p.renonciation && !a.toutDeSuite)) return;
    setAchat({ ...a, envoi: true, erreur: null });
    // En suspens dès le départ : une page quittée ou reprise pendant l'envoi garde la clé.
    enSuspens.current = { credits, cle: a.cle };
    const { statut, c } = await poster("credits", { credits, cle: a.cle, tout_de_suite: a.toutDeSuite });
    // Une panne sans rien de prélevé (la porte le sait) : une autre clé, comme après un refus de la carte.
    if (statut === 502 && c.rien_preleve === true) {
      enSuspens.current = null;
      return setAchat({ ...a, cle: crypto.randomUUID(), fige: false, envoi: false, erreur: texteDe(c) });
    }
    if (!ISSUE_CONNUE.has(statut)) {
      setAchat({ ...a, fige: true, envoi: false, erreur: texteDe(c) });
      return relire();
    }
    enSuspens.current = null;
    if (statut === 200) {
      setAchat(null);
      return relire();
    }
    if (statut === 402) return setAchat({ ...a, cle: crypto.randomUUID(), fige: false, envoi: false, erreur: texteDe(c) });
    if (statut === 403 && c.preuve === true && !apresPreuve) {
      setAchat({ ...a, envoi: false, erreur: null });
      return demanderPreuve(c, () => acheter(a, true));
    }
    if (statut === 409 || statut === 401 || statut === 404) {
      setAchat(null);
      return refus(statut === 404 ? 409 : statut, c, "credits", null);
    }
    setAchat({ ...a, envoi: false, erreur: texteDe(c) });
  }

  /** Choisir une offre sans abonnement : la page de paiement, ou d'abord le récapitulatif et la demande (hors de Suisse, sans essai). */
  function choisir(offre: Offre) {
    if (occupe) return;
    if (!p.essaiPossible && p.renonciation) return setPaie({ offre, an, toutDeSuite: false, envoi: false, erreur: null });
    void versStripe("commencer", { offre, rythme: an ? "an" : "mois", tout_de_suite: false, depuis: "forfait" }, "offres");
  }

  async function continuerPaie(x: Paie) {
    if (x.envoi || !x.toutDeSuite) return;
    setPaie({ ...x, envoi: true, erreur: null });
    const { statut, c } = await poster("commencer", { offre: x.offre, rythme: x.an ? "an" : "mois", tout_de_suite: true, depuis: "forfait" });
    if (statut === 200 && typeof c.url === "string" && c.essai !== true) return window.location.assign(c.url);
    if (statut === 200 || statut === 409 || statut === 401) {
      setPaie(null);
      return statut === 401 ? window.location.reload() : relire();
    }
    setPaie({ ...x, envoi: false, erreur: texteDe(c) });
  }

  // L'abonnement en tête : son nom, où il en est, et le geste qui va avec.
  const offre = p.offre;
  const sansAbo = p.etat === "sans" || !offre;
  const nom = offre ? NOMS[offre] : "";
  const rythme: Rythme = p.rythme ?? "mois";
  const prixAbo = offre ? prix(p.prix[offre][rythme], p.devise) : "";
  const nomAbo = p.etat === "essai" ? F.essaiDe(nom) : p.etat === "offert" || !p.rythme ? nom : rythme === "an" ? F.aLAnnee(nom) : F.auMois(nom);
  const portail = () => void versStripe("portail", {}, "abonnement");
  const facture = () => void versStripe("facture", {}, "abonnement");
  const lignes: LigneAbonnement[] = [];
  if (sansAbo) lignes.push({ texte: F.aucunAbonnement });
  else if (p.etat === "essai") {
    const fin = p.finEssai ?? p.fin;
    if (p.arret) lignes.push({ texte: nomAbo, valeur: F.annule(date(p.arret)), bouton: { libelle: F.reprendre, externe: true, agir: portail } });
    else {
      lignes.push({ texte: nomAbo, valeur: fin ? F.jusquAu(date(fin), prixAbo, rythme === "an") : null, bouton: { libelle: TC.gerer, externe: true, agir: portail } });
      // Les crédits de l'essai épuisés : l'abonnement commence tout de suite, la carte est déjà enregistrée.
      if (p.attente === "essai")
        lignes.push({ texte: F.creditsEssaiEpuises, bouton: { libelle: F.commencerMaintenant, plein: true, agir: () => void apresRelecture((q) => droits(q).essaiEpuise && setConfirmer("maintenant")) } });
    }
  } else if (p.etat === "actif") {
    if (p.arret) lignes.push({ texte: nomAbo, valeur: F.resilie(date(p.arret)), bouton: { libelle: F.reprendre, externe: true, agir: portail } });
    else lignes.push({ texte: nomAbo, valeur: p.fin ? F.prochainPaiement(prixAbo, date(p.fin)) : null, bouton: { libelle: TC.gerer, externe: true, agir: portail } });
  } else if (p.etat === "impaye") lignes.push({ texte: nomAbo, valeur: p.impayeLe ? F.paiementRefuseLe(prixAbo, date(p.impayeLe)) : null, bouton: { libelle: F.payer, plein: true, externe: true, agir: facture } });
  else if (p.etat === "pause") lignes.push({ texte: nomAbo, valeur: F.enPause(prixAbo), bouton: { libelle: F.payer, plein: true, externe: true, agir: facture } });
  // L'accès offert par l'équipe : l'offre seule, ni portail ni achat.
  else lignes.push({ texte: nomAbo });

  // Les crédits épuisés : un abonné seulement (ni l'essai, ni l'accès offert, ni sans abonnement). Acheter attend un
  // abonnement à jour (la porte le refuse impayé ou en pause).
  const { peutAcheter, peutUsage } = droits(p);
  const plafondActuel: number | "aucun" = p.usage.plafond === null ? "aucun" : p.usage.plafond / 100;
  const prixPlafond = p.usage.plafond === null ? null : prix(p.usage.plafond, p.devise);

  const prixCredit = p.prixCredit;

  return (
    <>
      <section className={GROUPE} aria-labelledby="f-abonnement" data-testid="abonnement">
        <h3 id="f-abonnement" className={GROUPE_TITRE}>{F.abonnement}</h3>
        <div className={R_CARTE}>
          {lignes.map((l) => (
            <div key={l.texte} className={R_LIGNE}>
              <span className={R_TXT}>
                {l.texte}
                {l.valeur && <span className={R_VAL}>{l.valeur}</span>}
              </span>
              {l.bouton && <BoutonLigne {...l.bouton} occupe={occupe} />}
            </div>
          ))}
        </div>
        {erreur?.ou === "abonnement" && <Erreur texte={erreur.texte} />}
      </section>

      {/* Le rythme des offres (la toile, .r-bascule) : un choix qui glisse, au milieu, un peu plus loin des offres. */}
      <div
        role="radiogroup"
        aria-label={F.paiement}
        onKeyDown={(e) => flechesRadio(e, RYTHMES, an ? 1 : 0, (r) => setAn(r === "an"))}
        className="relative mb-3 grid auto-cols-fr grid-flow-col self-center rounded-[80px] bg-c-carte p-1"
      >
        <span
          aria-hidden
          className="absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/2)] rounded-[50px] bg-c-accent transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none"
          style={{ transform: an ? "translateX(100%)" : "none" }}
        />
        {RYTHMES.map((r) => {
          const choisi = (r === "an") === an;
          return (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={choisi}
              tabIndex={choisi ? 0 : -1}
              onClick={() => setAn(r === "an")}
              className={`relative z-[1] inline-flex h-9 items-center justify-center gap-2 rounded-[50px] px-3 text-[14px] font-medium whitespace-nowrap transition-colors duration-[250ms] ${choisi ? "text-white" : "text-c-texte-2 hover:text-c-texte"}`}
            >
              {r === "mois" ? F.mensuel : F.annuel}
              {r === "an" && <span className="rounded-[20px] bg-[#1F945D] px-[7px] py-0.5 text-[11.5px] leading-4 font-semibold text-white">{TC.essai.deuxMois}</span>}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-3 grid-rows-[repeat(7,auto)] gap-x-2 gap-y-0 rounded-[18px] bg-c-carte p-1.5 @max-[700px]:flex @max-[700px]:flex-col @max-[700px]:gap-2" data-testid="offres">
          {OFFRES.map((o) => {
            const total = p.prix[o];
            const actuelle = !sansAbo && o === offre;
            // L'offre en cours, vue dans l'autre rythme : passer à l'annuel ou au mensuel (l'accès offert n'a pas de rythme).
            const autreRythme = actuelle && p.etat !== "offert" && an !== (rythme === "an");
            const geste = p.etat === "offert" ? null : sansAbo ? TC.essai.choisir(NOMS[o]) : autreRythme ? (an ? F.passerAnnuel : F.passerMensuel) : actuelle ? null : F.passerA(NOMS[o]);
            // Sans abonnement, la page de paiement ; sinon le portail de Stripe, sur le changement d'offre.
            const agir = () => {
              if (sansAbo) return choisir(o);
              void versStripe("portail", { flux: "changer", offre: o, rythme: an ? "an" : "mois" }, "offres");
            };
            return (
              <section
                key={o}
                aria-label={NOMS[o]}
                className={`row-span-7 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-[14px] px-3.5 pt-[18px] pb-3.5 @max-[700px]:flex @max-[700px]:flex-col ${actuelle ? "bg-c-champ" : ""}`}
              >
                <h4 className="m-0 flex items-center gap-2 text-[17px] leading-[22px] font-semibold text-c-texte">
                  <EmojiOffre offre={o} />
                  {NOMS[o]}
                </h4>
                <p className="m-0 mt-1.5 mb-3.5 pb-3.5 text-[24px] leading-7 font-semibold tracking-[-0.5px] text-c-texte tabular-nums shadow-[inset_0_calc(var(--fin)*-1)_0_var(--c-champ-5)]">
                  {prix(an ? parMoisDeLAnnee(total.an) : total.mois, p.devise)}
                  <span className="block text-[12px] leading-4 font-normal tracking-normal text-c-texte-3">{an ? TC.essai.parAn(prix(total.an, p.devise)) : TC.essai.parMois}</span>
                </p>
                <span className="mb-[9px] flex items-center gap-[7px] text-[13px] leading-[18px] font-medium text-c-texte">
                  <EmojiRubrique rubrique="clone" />
                  {F.votreClone}
                </span>
                <ListeOffre lignes={[...F.clone[o].map((t) => [t, true] as const), [F.reflexion, o !== "plus"] as const]} />
                <span className="mb-[9px] flex items-center gap-[7px] text-[13px] leading-[18px] font-medium text-c-texte">
                  <EmojiRubrique rubrique="service" />
                  {F.service}
                </span>
                <ListeOffre lignes={[[F.support[o], true]]} />
                {actuelle && !autreRythme ? (
                  <span className="mt-1 inline-flex h-9 items-center self-end justify-self-start text-[13.5px] font-medium text-c-texte-2">{F.votreOffre}</span>
                ) : geste ? (
                  <button type="button" aria-disabled={occupe} onClick={agir} className={`${R_PETIT} ${OCCUPE} mt-1 self-end justify-self-start`}>
                    {geste}
                    {!sansAbo && <Fleche />}
                  </button>
                ) : (
                  <span aria-hidden />
                )}
              </section>
            );
          })}
        </div>
        {erreur?.ou === "offres" && <Erreur texte={erreur.texte} />}
      </div>

      {(peutAcheter || peutUsage) && (
        <section className={GROUPE} aria-labelledby="f-credits" data-testid="credits-epuises">
          <h3 id="f-credits" className={GROUPE_TITRE}>{F.creditsEpuises}</h3>
          <div className={R_CARTE}>
            {peutAcheter && (
              <div className={R_LIGNE}>
                <span className={R_TXT}>
                  {F.acheterDesCredits}
                  {p.achetes > 0 && <span className={R_VAL}>{F.achetes(nombre(p.achetes))}</span>}
                </span>
                <button
                  type="button"
                  aria-disabled={occupe}
                  onClick={ouvrirAchat}
                  className={`${R_PETIT} ${OCCUPE}`}
                >
                  {F.acheter}
                </button>
              </div>
            )}
            {peutUsage && (
              <div className={R_LIGNE}>
                <span className={R_TXT}>{F.continuerUsage}</span>
                {/* Allumer engage un paiement : confirmé ; éteindre s'applique au clic. */}
                <Inter
                  libelle={F.continuerUsage}
                  coche={p.usage.actif}
                  basculer={() => {
                    if (occupe) return;
                    if (p.usage.actif) void regler({ actif: false });
                    else void apresRelecture((q) => droits(q).peutUsage && !q.usage.actif && setConfirmer("usage"));
                  }}
                />
              </div>
            )}
            {peutUsage && p.usage.actif && (
              <div className={R_LIGNE}>
                <span className={R_TXT}>{F.plafondDuMois}</span>
                <Glisse
                  libelle={F.plafondDuMois}
                  valeurs={p.plafonds.map((x) => x ?? "aucun")}
                  nom={(v) => (v === "aucun" ? F.aucun : prix(v * 100, p.devise))}
                  valeur={plafondActuel}
                  choisir={(v) => {
                    if (v !== plafondActuel) void regler({ plafond: v === "aucun" ? null : v });
                  }}
                  className="flex-none @max-[700px]:flex-[1_1_100%]"
                  boucle={false}
                />
              </div>
            )}
          </div>
          {erreur?.ou === "credits" && <Erreur texte={erreur.texte} />}
        </section>
      )}

      {offre && (
        <Confirmer
          question={F.commencerConfirmer(nom, prixAbo)}
          action={F.payerMontant(prixAbo)}
          ouvert={confirmer === "maintenant"}
          fermer={() => setConfirmer(null)}
          faire={() => maintenant()}
        />
      )}
      {prixCredit !== null && (
        <Confirmer
          question={F.usageConfirmer(centimesDuCredit(prixCredit), prixPlafond)}
          action={TC.continuer}
          ouvert={confirmer === "usage"}
          fermer={() => setConfirmer(null)}
          faire={() => regler({ actif: true })}
        />
      )}

      {/* Acheter des crédits : un paquet, la demande de commencer tout de suite hors de Suisse, puis payer. */}
      <Fenetre ouvert={!!achat && !preuve} fermer={() => !achat?.envoi && setAchat(null)} titre={F.acheterDesCredits} large>
        {achat && prixCredit !== null && (
          <div className="flex flex-col gap-4">
            <div
              role="radiogroup"
              aria-label={F.credits}
              className="flex flex-col gap-2"
              onKeyDown={(e) => flechesRadio(e, p.paquets.map((_, k) => k), achat.paquet, (k) => choisirPaquet(achat, k))}
            >
              {p.paquets.map((n, k) => {
                const choisi = k === achat.paquet;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={choisi}
                    tabIndex={choisi ? 0 : -1}
                    aria-disabled={achat.fige && !choisi}
                    onClick={() => choisirPaquet(achat, k)}
                    className={`flex min-h-[52px] w-full items-center gap-3 rounded-[14px] bg-c-champ px-4 text-left text-[15px] leading-5 text-c-texte transition-colors duration-200 hover:bg-c-champ-survol focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-c-texte motion-reduce:transition-none ${choisi ? "font-semibold" : ""}`}
                  >
                    <span className="min-w-0 flex-1">{F.paquet(nombre(n))}</span>
                    <b className={`tabular-nums ${choisi ? "font-semibold" : "font-medium"}`}>{prix(prixDuPaquet(n, prixCredit), p.devise)}</b>
                    <Coche className={choisi ? "" : "invisible"} />
                  </button>
                );
              })}
            </div>
            {p.renonciation && <CaseToutDeSuite coche={achat.toutDeSuite} basculer={() => setAchat({ ...achat, toutDeSuite: !achat.toutDeSuite })} />}
            <Erreur texte={achat.erreur} />
            <ActionsFenetre>
              <button type="button" className={BOUTON2_FEN} disabled={achat.envoi} onClick={() => setAchat(null)}>{TC.annuler}</button>
              <button type="button" aria-disabled={achat.envoi || (p.renonciation && !achat.toutDeSuite)} className={PRINCIPAL} onClick={() => void acheter(achat)}>
                {F.payerMontant(prix(prixDuPaquet(p.paquets[achat.paquet] ?? 0, prixCredit), p.devise))}
              </button>
            </ActionsFenetre>
          </div>
        )}
      </Fenetre>

      {/* Choisir une offre sans abonnement, hors de Suisse et sans essai : ce qui sera payé, la demande, puis Stripe. */}
      <Fenetre ouvert={!!paie} fermer={() => !paie?.envoi && setPaie(null)} titre={paie ? (paie.an ? F.aLAnnee(NOMS[paie.offre]) : F.auMois(NOMS[paie.offre])) : ""} large>
        {paie && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col rounded-[14px] bg-c-champ px-3.5 py-1">
              {[F.aujourdhui, paie.an ? F.puisChaqueAnnee : F.puisChaqueMois].map((l, k) => (
                <div key={l} className={`flex justify-between gap-4 py-[9px] text-[14.5px] leading-[21px] text-c-texte-2 ${k ? "shadow-[inset_0_var(--fin)_0_var(--c-champ-5)]" : ""}`}>
                  <span>{l}</span>
                  <b className="text-right font-medium text-c-texte tabular-nums">{prix(p.prix[paie.offre][paie.an ? "an" : "mois"], p.devise)}</b>
                </div>
              ))}
            </div>
            <CaseToutDeSuite coche={paie.toutDeSuite} basculer={() => setPaie({ ...paie, toutDeSuite: !paie.toutDeSuite })} />
            <Erreur texte={paie.erreur} />
            <ActionsFenetre>
              <button type="button" className={BOUTON2_FEN} disabled={paie.envoi} onClick={() => setPaie(null)}>{TC.annuler}</button>
              <button type="button" aria-disabled={paie.envoi || !paie.toutDeSuite} className={PRINCIPAL} onClick={() => void continuerPaie(paie)}>
                {TC.continuer}
              </button>
            </ActionsFenetre>
          </div>
        )}
      </Fenetre>

      <FenetrePreuve
        facteurs={preuve?.facteurs ?? facteurs}
        ouvert={preuve !== null}
        fermer={() => setPreuve(null)}
        // La preuve faite, le geste repart seul : le bouton poussé était déjà la réponse.
        fait={async () => {
          const f = preuve?.refaire;
          setPreuve(null);
          await f?.();
        }}
        secours={false}
        // Un compte sans clé ni application : le code reçu à son e-mail, sa seule preuve, vaut au plancher (Q6 de l'audit).
        parCourriel
      />
    </>
  );
}

/** Les lignes d'une rubrique d'une offre : comprise (la coche), ou non (un trait, dit aux lecteurs d'écran). */
function ListeOffre({ lignes }: { lignes: readonly (readonly [string, boolean])[] }) {
  return (
    <ul className="m-0 mb-3.5 flex list-none flex-col gap-[7px] p-0">
      {lignes.map(([texte, oui]) => (
        <li key={texte} className={`flex items-start gap-[7px] text-[12.5px] leading-[17px] ${oui ? "text-c-texte" : "text-[var(--c-gris-4)]"}`}>
          {oui ? (
            <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden className="mt-[1.5px] size-3.5 flex-none text-c-texte-2">
              <path d="M205.66,85.66l-96,96a8,8,0,0,1-11.32,0l-40-40a8,8,0,0,1,11.32-11.32L104,164.69l90.34-90.35a8,8,0,0,1,11.32,11.32Z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden className="mt-[1.5px] size-3.5 flex-none text-[#4A4C52]">
              <path d="M7 12h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
          <span>
            {!oui && <span className="sr-only">{TC.essai.sansCela}</span>}
            {texte}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Un nombre de crédits, ses milliers séparés par une espace fine insécable (comme la page Utilisation). */
const nombre = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
